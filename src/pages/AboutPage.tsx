import { Link } from "react-router";
import { HomeIcon, MailIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import BoxShareButton from "@/components/BoxShareButton";
import TextContent from "@/components/content/TextContent";

const ABOUT_MARKDOWN = `
# Hello,
## We are SUNKen SHIP
SUNKen SHIP is a creative technology collective dedicated to building tools, systems, and experiences that exist for the sake of innovation, design, and human curiosity rather than mere profit.

# Links
[SUNKen SHIP](https://sunken-ships.com)
`;

export default function AboutPage() {
  return (
    <div className="grid grid-rows-[2.5rem_1fr] grid-cols-[1fr_0.25fr] min-h-screen p-8 sm:p-20 gap-4 lg:gap-16 font-[family-name:var(--font-geist-mono)]">
      <div className="flex flex-row space-x-2 items-center">
        <Button variant="outline" size="icon" asChild>
          <Link to="/" aria-label="Home">
            <HomeIcon className="w-4 h-4" />
          </Link>
        </Button>
        <h2 className="text-2xl">/about</h2>
      </div>
      <div id="actions" className="flex gap-2 sticky top-6 justify-end">
        <Button className="cursor-pointer" size="lg" asChild>
          <a href="mailto:technology@sunken-ships.com">
            <MailIcon />
            <span>Contact Us</span>
          </a>
        </Button>
        <BoxShareButton boxName="about" boxId="about" />
      </div>
      <div
        id="content"
        className="grid grid-cols-1 lg:grid-cols-3 gap-2 col-span-2 lg:col-span-1 content-start"
      >
        <TextContent id="about" content={ABOUT_MARKDOWN} />
      </div>
    </div>
  );
}
