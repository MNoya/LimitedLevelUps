export const LandingLoader = ({ label }: { label: string }) => (
  <div className="w-full max-w-[360px] flex flex-col gap-3">
    <span className="font-mono font-bold text-[14px] tracking-[0.12em] text-green uppercase">{label}</span>
    <div className="relative h-[6px] bg-white/10 overflow-hidden">
      <div className="w-loader-sweep absolute inset-y-0 w-2/5 bg-[linear-gradient(90deg,#ea8d66,#fdef8a,#8bcc93,#a6dced,#6f75aa,#e599c2)]" />
    </div>
  </div>
);
