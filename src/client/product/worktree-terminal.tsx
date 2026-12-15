import { TerminalIcon } from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { Button } from "../components/ui/button";
import type { ConsoleTarget } from "./remote-terminal";

const Console = lazy(() => import("./remote-terminal"));

export const WorktreeTerminal = ({
  repoPath,
  worktreeId,
  branch,
}: {
  repoPath: string;
  worktreeId: string;
  branch: string;
}) => {
  const [selection, setSelection] = useState<ConsoleTarget | null>(null);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        aria-label={`Open terminal for ${branch}`}
        onClick={() =>
          setSelection({
            host: "This Mac",
            id: "local",
            label: branch,
            target: { repoPath, worktreeId },
          })
        }
      >
        <TerminalIcon /> Terminal
      </Button>
      {selection && (
        <Suspense fallback={<output>Opening terminal…</output>}>
          <Console selection={selection} close={() => setSelection(null)} />
        </Suspense>
      )}
    </>
  );
};
