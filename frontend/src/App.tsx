import Navbar from "./components/NavBar";
import MapLayout from "./components/MapLayout";
import FacilitiesLogin from "./pages/FacilitiesLogin";
import FacilitiesDashboard from "./pages/FacilitiesDashboard";
import About from "./pages/About";
import ExploreMap from "./pages/ExploreMap";
import "./App.css";

function App() {
  const path = window.location.pathname;

  if (path === "/facilities/login") {
    return <FacilitiesLogin />;
  }

  if (path === "/facilities/dashboard") {
    return <FacilitiesDashboard />;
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