import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import Home from "@/pages/Home";
import { useWebSocket } from "@/hooks/useWebSocket";
import { useUptimeTracker } from "@/store/useRadarStore.js";

function AppContent() {
  useWebSocket();
  useUptimeTracker();
  
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Home />} />
      </Routes>
    </Router>
  );
}

export default function App() {
  return <AppContent />;
}
