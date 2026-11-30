
import ArcGISMap from "./ArcGISMap";
import "./MapLayout.css";

function MapLayout() {
  return (
    <section id="map" className="map-layout">
      <aside className="map-sidebar">
        <div className="map-key">
          <h2>Map Key</h2>

          <div className="key-divider"></div>

          <div className="key-item">
            <span className="key-color non-student"></span>
            <span>Non-Student Parking</span>
          </div>

          <div className="key-item">
            <span className="key-color student"></span>
            <span>Student Parking</span>
          </div>

          <div className="key-item">
            <span className="key-color construction"></span>
            <span>Construction Zones</span>
          </div>
        </div>
      </aside>

      <div className="map-container">
        <ArcGISMap />
      </div>
    </section>
  );
}

export default MapLayout;
