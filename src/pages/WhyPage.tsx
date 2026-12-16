import { Link } from "react-router";
import { HomeIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import BoxShareButton from "@/components/BoxShareButton";
import TextContent from "@/components/content/TextContent";

const WHY_PAGE_MARKDOWN = `
# Why we built Box?

I see the people that build products and services and showcase them to the world and I always wanted to do that, I have built a lot for other people and my job but I dont think I am getting any better. So this project serves two things, one is to build something useful and the other is to build in public.

This is my the github link to the project: [box](https://github.com/saifuddm/box). The repository is public and I would love to get feedback on the code, design, and ideas.

# What do we use Box for?

- I create grocery lists and share with my family so they can add anything I missed, and because it gets deleted in 24 hours there is pressure for me to actually go and buy the grocery haha.
- I use it to pass information between my devices from Iphone to Windows without having to sign in to anything, why not google drive? IDK
- Used it one time to plan a party with friends. Food options, activities, locations.
- My friend one time used it to send a PDF document to the public print computers.
`;

export default function WhyPage() {
  return (
    <div className="grid grid-rows-[2.5rem_1fr] grid-cols-[1fr_0.25fr] min-h-screen p-8 sm:p-20 gap-4 lg:gap-16 font-[family-name:var(--font-geist-mono)]">
      <div className="flex flex-row space-x-2 items-center">
        <Button variant="outline" size="icon" asChild>
          <Link to="/" aria-label="Home">
            <HomeIcon className="w-4 h-4" />
          </Link>
        </Button>
        <h2 className="text-2xl">/why</h2>
      </div>
      <div id="actions" className="flex gap-2 sticky top-6 justify-end">
        <BoxShareButton boxName="why" boxId="why" />
      </div>
      <div
        id="content"
        className="grid grid-cols-1 lg:grid-cols-3 gap-2 col-span-2 lg:col-span-1 content-start"
      >
        <TextContent
          id="why"
          content={WHY_PAGE_MARKDOWN}
          className="lg:col-span-3"
        />
      </div>
    </div>
  );
}
