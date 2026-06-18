## 1. 架构设计

```mermaid
graph TD
    subgraph "数据采集层"
        A1["相控阵雷达阵列#1"]
        A2["相控阵雷达阵列#2"]
        AN["相控阵雷达阵列#N"]
    end
    
    subgraph "传输层"
        B["UDP组播网络 (239.0.0.0/8)"]
    end
    
    subgraph "后端服务层 - Node.js"
        C["UDP组播接收模块"]
        D["报文解析与验证"]
        E["球坐标转直角坐标引擎"]
        F["目标跟踪与关联"]
        G["轨迹数据缓存(RingBuffer)"]
        H["WebSocket服务"]
        I["告警引擎"]
        J["配置管理服务"]
    end
    
    subgraph "前端展现层 - Three.js/WebGL"
        K["WebSocket客户端"]
        L["场景管理模块"]
        M["雷达波束渲染器"]
        N["目标标绘系统"]
        O["轨迹渲染系统"]
        P["UI控制面板"]
        Q["数据统计面板"]
    end
    
    A1 --> B
    A2 --> B
    AN --> B
    B --> C
    C --> D
    D --> E
    E --> F
    F --> G
    F --> I
    G --> H
    I --> H
    J --> H
    H --> K
    K --> L
    L --> M
    L --> N
    N --> O
    L --> P
    L --> Q
```

## 2. 技术描述

### 2.1 技术栈选型

| 层级 | 技术选型 | 版本 | 说明 |
|------|---------|------|------|
| 前端框架 | React | 18.x | 构建可复用的UI组件 |
| 3D引擎 | Three.js | r160+ | WebGL 3D渲染核心引擎 |
| 前端构建 | Vite | 5.x | 高性能构建工具与开发服务器 |
| 样式方案 | Tailwind CSS | 3.x | 原子化CSS框架 |
| 状态管理 | Zustand | 4.x | 轻量级状态管理 |
| WebSocket | ws | 8.x | 高性能WebSocket库 |
| 后端运行时 | Node.js | 20.x LTS | JavaScript服务端运行环境 |
| UDP网络 | Node.js dgram | 内置 | UDP组播数据接收 |
| 后端框架 | Express | 4.x | HTTP服务与API路由 |

### 2.2 关键技术决策

1. **坐标系转换算法**：采用高精度双精度浮点运算，球面坐标系转笛卡尔坐标系，考虑地球曲率修正
2. **高性能数据处理**：使用Node.js事件循环机制，UDP接收与坐标转换在独立Worker线程中执行
3. **前端渲染优化**：
   - 采用BufferGeometry减少Draw Call
   - 使用InstancedMesh渲染大量相似目标
   - 轨迹线使用动态更新的LineGeometry
   - 帧时间预算管理，确保60FPS稳定输出
4. **数据缓存策略**：后端采用环形缓冲区(RingBuffer)存储历史轨迹数据，前端采用增量更新机制

## 3. 路由定义

| 路由 | 方法 | 用途 |
|------|------|------|
| / | GET | 主页面 - 3D态势监控大屏 |
| /api/config | GET | 获取系统配置 |
| /api/config | POST | 更新系统配置 |
| /api/radars | GET | 获取雷达阵列列表 |
| /api/radars/:id | GET | 获取单个雷达详情 |
| /api/radars | POST | 添加雷达站点 |
| /api/targets | GET | 获取当前目标列表 |
| /api/alerts | GET | 获取告警列表 |
| /api/targets/:id/history | GET | 获取目标历史轨迹 |
| /ws | WebSocket | 实时数据流通道 |

## 4. API 定义

### 4.1 WebSocket 消息协议

#### 雷达报文格式 (UDP → 后端)
```typescript
interface RadarPacket {
  radarId: string;
  timestamp: number;
  sequence: number;
  targets: TargetSpherical[];
}

interface TargetSpherical {
  id: string;
  range: number;
  azimuth: number;
  elevation: number;
  speed: number;
  heading: number;
  type: TargetType;
  iff: IFFCode;
}
```

#### 转换后格式 (后端 → 前端 WebSocket)
```typescript
interface TargetCartesian {
  id: string;
  radarId: string;
  timestamp: number;
  x: number;
  y: number;
  z: number;
  lat?: number;
  lon?: number;
  alt: number;
  speed: number;
  heading: number;
  type: TargetType;
  iff: IFFCode;
  confidence: number;
}

type TargetType = 'fighter' | 'bomber' | 'missile' | 'helicopter' | 'civil' | 'unknown';
type IFFCode = 'friendly' | 'hostile' | 'neutral' | 'unknown';

interface WSMessage<T> {
  type: 'target_update' | 'radar_status' | 'alert' | 'batch_update';
  data: T;
  timestamp: number;
}
```

### 4.2 REST API 响应格式

```typescript
interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  timestamp: number;
}

interface RadarSite {
  id: string;
  name: string;
  lat: number;
  lon: number;
  alt: number;
  maxRange: number;
  azimuthSpan: number;
  elevationSpan: number;
  scanSpeed: number;
  status: 'online' | 'offline' | 'error';
}

interface Alert {
  id: string;
  type: 'intrusion' | 'collision_risk' | 'iff_unknown' | 'system_error';
  severity: 'critical' | 'warning' | 'info';
  targetId?: string;
  message: string;
  timestamp: number;
  acknowledged: boolean;
}
```

## 5. 服务器架构图

```mermaid
graph TD
    subgraph "Node.js 进程"
        subgraph "主线程"
            A["HTTP/WS Server (Express + ws)"]
            B["客户端连接管理"]
            C["广播调度器"]
        end
        
        subgraph "Worker 线程池"
            D["UDP Receiver Worker 1"]
            E["UDP Receiver Worker 2"]
            F["坐标转换 Worker"]
            G["目标跟踪 Worker"]
        end
        
        subgraph "共享内存"
            H["目标状态缓存"]
            I["轨迹环形缓冲区"]
            J["系统配置存储"]
        end
    end
    
    D --> F
    E --> F
    F --> G
    G --> H
    G --> I
    C --> H
    C --> I
    B --> C
    A --> B
```

## 6. 数据模型

### 6.1 数据模型定义

```mermaid
erDiagram
    RADAR_SITE ||--o{ TARGET_DETECTION : "探测"
    TARGET ||--o{ TARGET_DETECTION : "被探测"
    TARGET ||--o{ TRAJECTORY_POINT : "产生"
    TARGET ||--o{ ALERT : "触发"
    
    RADAR_SITE {
        string id PK
        string name
        float lat
        float lon
        float alt
        float max_range
        float azimuth_span
        float elevation_span
        float scan_speed
        string status
        datetime created_at
        datetime updated_at
    }
    
    TARGET {
        string id PK
        string type
        string iff_code
        float speed
        float heading
        float confidence
        datetime first_seen
        datetime last_seen
    }
    
    TARGET_DETECTION {
        string id PK
        string radar_id FK
        string target_id FK
        float range
        float azimuth
        float elevation
        float x
        float y
        float z
        int sequence
        datetime timestamp
    }
    
    TRAJECTORY_POINT {
        string id PK
        string target_id FK
        float x
        float y
        float z
        float speed
        float heading
        datetime timestamp
    }
    
    ALERT {
        string id PK
        string type
        string severity
        string target_id FK
        string message
        boolean acknowledged
        datetime timestamp
    }
```

### 6.2 坐标系转换核心算法

**球坐标转直角坐标公式**：

给定雷达站坐标 (lat₀, lon₀, alt₀)，目标球坐标 (Range, Azimuth, Elevation)：

```
X = Range × cos(Elevation) × sin(Azimuth)
Y = Range × cos(Elevation) × cos(Azimuth)
Z = Range × sin(Elevation) + alt₀
```

大地坐标转换（考虑地球曲率）：
```
R = 6378137.0 (地球长半径, 米)
e² = 0.00669437999014 (第一偏心率平方)

N = R / sqrt(1 - e² × sin²(lat₀))

x = (N + alt₀) × cos(lat₀) × cos(lon₀)
y = (N + alt₀) × cos(lat₀) × sin(lon₀)
z = (N × (1 - e²) + alt₀) × sin(lat₀)
```

### 6.3 核心常量定义

```typescript
const CONSTANTS = {
  EARTH_RADIUS: 6378137.0,
  EARTH_FLATTENING: 1 / 298.257223563,
  LIGHT_SPEED: 299792458,
  MAX_TARGETS: 200,
  TRAJECTORY_MAX_POINTS: 1000,
  UDP_MULTICAST_ADDR: '239.255.0.1',
  UDP_PORT: 41234,
  WS_PORT: 8080,
  COORDINATE_PRECISION: 6,
  SCALE_FACTOR: 0.001,
} as const;
```

## 7. 前端核心组件

### 7.1 3D场景组件树

```
<App>
  <HeaderBar />
  <div className="main-container">
    <LeftSidebar />
    <Scene3D>
      <OrbitControls />
      <Stars />
      <EarthGrid />
      <Atmosphere />
      <RadarStation />
      <RadarBeam />
      <TargetGroup>
        <TargetModel />
        <TrajectoryLine />
      </TargetGroup>
      <PostProcessing />
    </Scene3D>
    <RightSidebar />
  </div>
  <FooterBar />
</App>
```

### 7.2 雷达波束Frustum几何体

```typescript
interface FrustumParams {
  nearRadius: number;
  farRadius: number;
  height: number;
  radialSegments: number;
  heightSegments: number;
  openEnded: boolean;
  azimuthStart: number;
  azimuthLength: number;
}
```
