export const FindableText = ({ text }: { text: string }) => (
  <span className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden text-center font-body text-[12px] leading-none text-transparent">
    {text}
  </span>
);
