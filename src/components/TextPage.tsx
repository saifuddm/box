import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronLeft } from "lucide-react";
import { HeaderLink, SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";

/** The shell About and Why share: header, a back link, a 760 px article, and the footer. */
export function TextPage({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-[1120px] px-4 pb-12 sm:px-7 sm:pb-16">
      <SiteHeader>
        <HeaderLink to="/about">About</HeaderLink>
        <HeaderLink to="/why">Why</HeaderLink>
      </SiteHeader>
      <article className="mt-8 mb-14 grid max-w-[760px] gap-[18px]">
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-1 text-sm text-sub no-underline hover:text-text"
        >
          <ChevronLeft className="size-4" /> Home
        </Link>
        <h1 className="m-0 text-4xl leading-[42px] font-[650] tracking-[-0.02em] text-balance">
          {title}
        </h1>
        <p className="m-0 max-w-[34em] text-base leading-6 text-pretty text-sub sm:text-[19px] sm:leading-7">
          {lead}
        </p>
        {children}
      </article>
      <SiteFooter />
    </div>
  );
}
