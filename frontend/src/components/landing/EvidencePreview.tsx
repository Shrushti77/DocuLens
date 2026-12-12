import { ArrowUpRight } from 'lucide-react'
import { DocuLensMark } from '../brand/Logo'

export function EvidencePreview() {
  return (
    <div
      role="img"
      aria-label="Evidence preview showing a highlighted operating-cost figure linked to page two of the Northwind sample report"
      className="evidence-stage relative aspect-[1.16/1] min-h-[360px] w-full overflow-hidden rounded-[18px] border border-[#2b443a] text-[#f5f2e7] shadow-lift"
    >
      <div className="absolute inset-x-5 top-5 z-30 flex items-center justify-between sm:inset-x-7 sm:top-6">
        <div className="flex items-center gap-2.5">
          <DocuLensMark size={25} tone="inverse" />
          <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-[#e2e8dc] sm:text-[10px]">
            DocuLens <span className="text-[#91a69a]">/ source view</span>
          </span>
        </div>
        <span className="hidden items-center gap-2 font-mono text-[9px] uppercase tracking-[0.12em] text-[#91a69a] sm:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-[#d9ed6b]" />
          Page-linked fact
        </span>
      </div>
      <div className="absolute inset-x-5 top-[58px] z-20 h-px bg-white/10 sm:inset-x-7 sm:top-[68px]" aria-hidden="true" />

      <div
        className="absolute bottom-[12%] left-[7%] top-[19%] z-10 w-[62%]"
        aria-hidden="true"
      >
        <div className="h-full w-full rotate-[-3deg] border border-[#dad6c9] bg-[#f8f5ea] p-[4.5%] text-[#18231f] shadow-[0_18px_36px_-20px_rgba(0,0,0,0.7)] sm:p-[5%]">
          <div className="flex items-center justify-between gap-2 border-b border-[#d9d5c8] pb-[4%] font-mono text-[7px] uppercase tracking-[0.13em] text-[#68716a] sm:text-[8px]">
            <span>Northwind Renewables</span>
            <span>Annual review · 2024</span>
          </div>
          <p className="mt-[6%] font-mono text-[7px] uppercase tracking-[0.15em] text-[#788078] sm:text-[8px]">
            Operating summary
          </p>
          <h2 className="mt-[2.5%] font-serif text-[clamp(23px,3.2vw,34px)] leading-[0.94] tracking-[-0.035em]">
            Unit costs<br />per MWh
          </h2>
          <p className="mt-[6%] max-w-[29ch] text-[clamp(8px,1.15vw,11px)] leading-[1.5] text-[#59635d]">
            One figure, kept with the sentence that supports it.
          </p>
          <div className="mt-[7%] border-l-[3px] border-[#9eb322] bg-[#e9efc4] px-[5%] py-[3.5%]">
            <p className="font-mono text-[6.5px] uppercase tracking-[0.14em] text-[#69712d] sm:text-[7px]">Highlighted in source · p. 02</p>
            <p className="mt-1 font-serif text-[clamp(11px,1.75vw,16px)] italic leading-tight text-[#263323]">
              “31.4 euros per MWh”
            </p>
          </div>
          <div className="mt-[6%] flex items-end justify-between border-t border-[#d9d5c8] pt-[3%] font-mono text-[7px] uppercase tracking-[0.12em] text-[#899087] sm:text-[8px]">
            <span>Research copy</span>
            <span>02 / 05</span>
          </div>
        </div>
      </div>

      <div
        className="absolute right-[6%] top-[46%] z-20 w-[46%]"
        aria-hidden="true"
      >
        <div className="rotate-[2deg] border border-[#c1d248] bg-[#d9ed6b] px-[4%] py-[4.5%] text-[#17251f] shadow-[0_18px_40px_-22px_rgba(0,0,0,0.75)] sm:px-[5%] sm:py-[5%]">
          <div className="flex items-center justify-between gap-2 font-mono text-[7px] uppercase tracking-[0.14em] text-[#59642a] sm:text-[8px]">
            <span>Extracted figure</span>
            <span className="h-1.5 w-1.5 rounded-full bg-[#38664b]" />
          </div>
          <p className="mt-[9%] font-serif text-[clamp(23px,4vw,42px)] leading-[0.85] tracking-[-0.04em]">31.4</p>
          <p className="mt-1 text-[clamp(9px,1.3vw,12px)] font-medium tracking-[-0.02em]">EUR / MWh</p>
          <div className="mt-[10%] flex items-center justify-between border-t border-[#53632e]/30 pt-[5%] font-mono text-[7px] uppercase tracking-[0.12em] text-[#58632c] sm:text-[8px]">
            <span>Source · page 02</span>
            <ArrowUpRight size={12} strokeWidth={1.8} />
          </div>
        </div>
      </div>

      <div className="absolute bottom-[5%] left-[7%] z-30 flex items-center gap-2 font-mono text-[7px] uppercase tracking-[0.15em] text-[#91a69a] sm:text-[8px]">
        <span className="h-px w-5 bg-[#d9ed6b]" />
        Value <span className="text-[#d9ed6b]">→</span> Exact source
      </div>
      <span className="absolute bottom-[5%] right-[7%] z-30 font-mono text-[7px] uppercase tracking-[0.12em] text-[#627a6e] sm:text-[8px]">
        Citation attached.
      </span>
    </div>
  )
}
