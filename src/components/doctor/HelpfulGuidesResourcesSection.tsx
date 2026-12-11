import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SlotImage } from "@/components/common/SlotImage";

const HELPFUL_GUIDES = [
  {
    slot: 29,
    title: "Breast Self-Examination Guide",
    desc: "Step-by-step physical inspection and palpation protocol to understand your baseline tissue monthly.",
    link: "/patient-education#self-examination",
  },
  {
    slot: 30,
    title: "Mammogram: What to Expect",
    desc: "Complete walkthrough of the mammography screening process, comfort tips, and understanding imaging reports.",
    link: "/screening-diagnosis#mammogram",
  },
  {
    slot: 31,
    title: "Understanding Breast Biopsies",
    desc: "Detailed explanation of FNAC, core needle biopsy, and why tissue testing provides definitive peace of mind.",
    link: "/screening-diagnosis#biopsy",
  },
  {
    slot: 32,
    title: "Lifestyle Tips for Breast Health",
    desc: "Practical evidence-based guidelines on nutrition, physical exercise, and maintaining hormonal balance.",
    link: "/patient-education#lifestyle",
  },
];

export default function HelpfulGuidesResourcesSection() {
  return (
    <section
      id="helpful-guides"
      className="w-full py-14 lg:py-20 bg-[#FAF7F8] border-b border-[#F5E6EA]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-10">
          <span className="text-xs font-bold tracking-widest uppercase text-[#D84C70] block mb-2">
            EDUCATIONAL ARTICLES
          </span>
          <h2 className="font-serif text-2xl sm:text-4xl font-bold text-slate-900">
            Helpful Guides &amp; Resources
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {HELPFUL_GUIDES.map((guide) => (
            <div
              key={guide.slot}
              className="bg-white rounded-3xl border border-[#F0D5DC] overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between group"
            >
              <div>
                <div className="relative w-full aspect-[4/3] bg-[#FFF5F7] overflow-hidden">
                  <SlotImage
                    slot={guide.slot}
                    fill
                    className="object-cover group-hover:scale-105 transition-transform duration-300"
                    sizes="(max-width: 768px) 100vw, 300px"
                  />
                </div>
                <div className="p-5 space-y-2">
                  <h4 className="font-serif text-base font-bold text-slate-900 group-hover:text-[#88213B] transition-colors leading-snug">
                    {guide.title}
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {guide.desc}
                  </p>
                </div>
              </div>

              <div className="p-5 pt-0">
                <Link
                  href={guide.link}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#88213B] hover:text-[#D84C70]"
                >
                  <span>Read Guide</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
