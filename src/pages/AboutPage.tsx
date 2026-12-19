import { TextPage } from "@/components/TextPage";

export default function AboutPage() {
  return (
    <TextPage
      title="We are SUNKen SHIP"
      lead="A creative technology collective building tools, systems, and experiences for the sake of innovation, design, and curiosity rather than profit."
    >
      <div className="flex flex-wrap gap-2">
        <a className="btn pri" href="mailto:technology@sunken-ships.com">
          Contact us
        </a>
        <a
          className="btn"
          href="https://sunken-ships.com"
          target="_blank"
          rel="noreferrer"
        >
          sunken-ships.com
        </a>
      </div>
    </TextPage>
  );
}
