import "./NavBar.css";

function NavBar() {
  const path = window.location.pathname;

  return (
    <header className="navbar">
      <div className="navbar-brand">
        <span className="navbar-logo">UMBC</span>
        <span className="navbar-title">Campus Map</span>
      </div>

      <nav className="navbar-links" aria-label="Main navigation">
        <a
          href="/"
          className={path === "/" ? "active" : ""}
        >
          Home
        </a>

        <a
          href="/explore"
          className={path === "/explore" ? "active" : ""}
        >
          Explore Map
        </a>

        <a
          href="/about"
          className={path === "/about" ? "active" : ""}
        >
          About
        </a>
      </nav>

      <a href="/facilities/login" className="navbar-login">
        Facilities Login
      </a>
    </header>
  );
}

export default NavBar;