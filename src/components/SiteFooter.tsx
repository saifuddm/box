import { Link } from "react-router";

const linkClass = "text-sub no-underline hover:text-text";

export function SiteFooter() {
  return (
    <footer className="flex flex-wrap items-center gap-3.5 border-t border-line pt-5 text-[13px] text-sub">
      <span>
        Boxjelly is open source. Made by{" "}
        <a
          className={linkClass}
          href="https://sunken-ships.com"
          target="_blank"
          rel="noreferrer"
        >
          SUNKen SHIP
        </a>
        .
      </span>
      <span className="flex-1" />
      <Link className={linkClass} to="/about">
        About
      </Link>
      <Link className={linkClass} to="/why">
        Why
      </Link>
      <Link className={linkClass} to="/share">
        Share from apps
      </Link>
      <Link className={linkClass} to="/demo">
        Demo
      </Link>
      <a
        className={linkClass}
        href="https://github.com/saifuddm/boxjelly"
        target="_blank"
        rel="noreferrer"
      >
        GitHub
      </a>
    </footer>
  );
}
