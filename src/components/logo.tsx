import { cn } from "@/lib/format";

export function Logo({
  theme = "dark",
  size = "md",
  showTagline = true,
}: {
  theme?: "dark" | "light";
  size?: "sm" | "md";
  showTagline?: boolean;
}) {
  const isDark = theme === "dark";
  return (
    <div className="leading-none">
      <div className={cn("flex items-baseline font-extrabold tracking-[-0.05em]", size === "sm" ? "text-[16px]" : "text-[18px]")}>
        <span className={isDark ? "text-white" : "text-forest-950"}>Mavuno</span>
        <span className={isDark ? "text-sun-300" : "text-forest-500"}>Shield</span>
      </div>
      {showTagline && (
        <div
          className={cn(
            "mt-1.5 text-[8.5px] font-semibold uppercase tracking-[0.16em]",
            isDark ? "text-forest-200/70" : "text-muted",
          )}
        >
          Drought cover · Kenya
        </div>
      )}
    </div>
  );
}
