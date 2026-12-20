import { DestinationExplorer } from "@/components/DestinationExplorer";
import { destinations } from "@/lib/destinations";

export default function Home() {
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="shrink-0 border-b border-slate-200 px-4 py-2.5">
        <h1 className="text-base font-semibold">
          Island Hopper (working title)
        </h1>
      </header>
      <DestinationExplorer destinations={destinations} />
    </div>
  );
}
