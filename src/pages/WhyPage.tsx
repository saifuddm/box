import { TextPage } from "@/components/TextPage";

const USES = [
  [
    "Grocery lists",
    "Shared with family so they can add anything I missed. It's gone in 24 hours, so I actually go shopping.",
  ],
  [
    "iPhone to Windows",
    "Passing things between devices without signing in to anything.",
  ],
  ["Planning a party", "Food options, activities, and locations with friends."],
  ["Public printers", "A friend sent a PDF to a library print computer."],
];

export default function WhyPage() {
  return (
    <TextPage
      title="Why we built Boxjelly"
      lead="To build something useful, and to build it in public. The code is open on GitHub, and feedback on the code, design, and ideas is welcome."
    >
      <h2 className="m-0 text-2xl leading-[30px] font-semibold">
        What we use it for
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3.5">
        {USES.map(([title, text]) => (
          <div key={title} className="panel content-start gap-1 p-[18px]">
            <h3 className="m-0 mb-0.5 text-base font-semibold">{title}</h3>
            <div className="muted">{text}</div>
          </div>
        ))}
      </div>
      <a
        className="btn justify-self-start"
        href="https://github.com/saifuddm/boxjelly"
        target="_blank"
        rel="noreferrer"
      >
        saifuddm/boxjelly on GitHub
      </a>
    </TextPage>
  );
}
