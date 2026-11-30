import "./About.css";

interface Feature {
  title: string;
  description: string;
}

const features: Feature[] = [
  {
    title: "Campus Search",
    description: "Quickly find campus buildings and points of interest.",
  },
  {
    title: "Interactive Map",
    description: "Explore UMBC through an interactive ArcGIS satellite map.",
  },
  {
    title: "Parking",
    description: "Locate parking lots and designated parking areas.",
  },
  {
    title: "Accessibility",
    description: "Explore accessibility-related information across campus.",
  },
  {
    title: "Construction",
    description: "View designated construction zones around campus.",
  },
  {
    title: "Campus Amenities",
    description: "Discover campus facilities, services, and resources.",
  },
];

function About() {
  return (
    <main className="about-page">

      {/* Hero Section */}
      <section className="about-hero">
        <span className="about-label">
          DISCOVER OUR CAMPUS
        </span>

        <h1>
          About the UMBC <span>Campus Map</span>
        </h1>

        <p>Explore. Navigate. Connect.</p>
      </section>

      {/* Our Purpose */}
      <section className="about-section">
        <span className="about-section-label">
          OUR PURPOSE
        </span>

        <h2>Making Campus Navigation Easier</h2>

        <p>
          The UMBC Interactive Campus Map is designed to help
          students, faculty, staff, and visitors navigate the
          University of Maryland, Baltimore County with ease.
        </p>

        <p>
          Powered by ArcGIS, our platform provides a centralized
          and user-friendly way to explore campus buildings,
          parking areas, accessibility information, construction
          zones, and campus amenities.
        </p>

        <p>
          Whether you are a new student looking for a classroom
          or a visitor exploring campus, our goal is to make
          finding your destination easier and more efficient.
        </p>
      </section>

      {/* Map Features */}
      <section className="about-features">
        <div className="about-section">
          <span className="about-section-label">
            WHAT WE OFFER
          </span>

          <h2>Explore Our Features</h2>

          <div className="about-feature-grid">
            {features.map((feature, index) => (
              <div
                className="about-feature-card"
                key={feature.title}
              >
                <span className="about-feature-number">
                  {String(index + 1).padStart(2, "0")}
                </span>

                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Facilities Management */}
      <section className="about-section">
        <div className="about-facilities">
          <span className="about-section-label">
            FACILITIES MANAGEMENT
          </span>

          <h2>A Dedicated Workspace for Staff</h2>

          <p>
            Authorized UMBC Facilities Management staff have
            access to a dedicated interface for managing campus
            map information, maintaining map layers, and updating
            campus locations.
          </p>

          <a
            href="/facilities/login"
            className="about-button"
          >
            Facilities Login
          </a>
        </div>
      </section>

      {/* About the Project */}
      <section className="about-section about-project">
        <span className="about-section-label">
          BEHIND THE PROJECT
        </span>

        <h2>Built by Students, for the Campus</h2>

        <p>
          This interactive GIS map was developed as part of the
          CMSC 447 Software Engineering course at the University
          of Maryland, Baltimore County.
        </p>

        <p>
          Our project combines modern web development and
          geographic information system technology to create
          a more connected, accessible, and intuitive campus
          experience.
        </p>

        <div className="about-technologies">
          <span>React</span>
          <span>TypeScript</span>
          <span>ArcGIS</span>
          <span>Flask</span>
        </div>
      </section>

      {/* Footer */}
      <footer className="about-footer">
        <h3>UMBC | Campus Map</h3>
        <p>Powered by ArcGIS</p>
        <p>CMSC 447 — Software Engineering</p>

        <small>
          © {new Date().getFullYear()} UMBC Campus Map Project
        </small>
      </footer>

    </main>
  );
}

export default About;