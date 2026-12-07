import { useEffect, useState } from "react";
import { authRequest } from "./auth";
import Navbar from "./components/NavBar";
import MapLayout from "./components/MapLayout";
import FacilitiesLogin from "./pages/FacilitiesLogin";
import FacilitiesDashboard from "./pages/FacilitiesDashboard";
import About from "./pages/About";
import ExploreMap from "./pages/ExploreMap";
import "./App.css";

function ProtectedDashboard() {
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [error, setError] = useState(false);
  const [facilitiesManager, setFacilitiesManager] = useState(false);
  useEffect(() => {
    let active = true;
    authRequest("auth_status").then(async (response) => {
      if (!active) return;
      if (response.status === 401) {
        window.location.replace("/facilities/login");
        return;
      }
      const data = await response.json();
      if (active && response.ok && data.success === true) {
        setFacilitiesManager(data.facilities_manager === true);
        setAuthorized(true);
      }
      else if (active) setError(true);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);
  if (error) return <p role="alert">Unable to verify your session. <a href="/facilities/login">Return to login</a></p>;
  if (!authorized) return <p role="status">Verifying session...</p>;
  return <FacilitiesDashboard isFacilitiesManager={facilitiesManager} />;
}

function App() {
  const path = window.location.pathname;

  if (path === "/facilities/login") {
    return <FacilitiesLogin />;
  }

  if (path === "/facilities/dashboard") {
    return <ProtectedDashboard />;
  }

  if (path === "/about") {
    return (
      <div className="app">
        <Navbar />
        <About />
      </div>
    );
  }

  if (path === "/explore") {
    return (
      <div className="app">
        <Navbar />
        <main>
          <ExploreMap />
        </main>
      </div>
    );
  }

  return (
    <div className="app">
      <Navbar />
      <main>
        <MapLayout />
      </main>
    </div>
  );
}

export default App;