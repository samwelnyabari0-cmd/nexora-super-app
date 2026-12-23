import * as React from "react";
import { NexoraConfirmDialog } from "@/components/nexora/NexoraConfirmDialog";

type ConfirmOptions = {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
};
type ConfirmContextValue = { confirm: (options: ConfirmOptions) => Promise<boolean> };
const ConfirmContext = React.createContext<ConfirmContextValue | null>(null);

export function NexoraConfirmProvider({ children }: { children: React.ReactNode }) {
  const [request, setRequest] = React.useState<ConfirmOptions | null>(null);
  const resolver = React.useRef<((accepted: boolean) => void) | null>(null);

  const finish = React.useCallback((accepted: boolean) => {
    const resolve = resolver.current;
    resolver.current = null;
    setRequest(null);
    resolve?.(accepted);
  }, []);

  const confirm = React.useCallback((options: ConfirmOptions) => {
    if (resolver.current) resolver.current(false);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setRequest(options);
    });
  }, []);

  React.useEffect(() => () => {
    resolver.current?.(false);
    resolver.current = null;
  }, []);

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      <NexoraConfirmDialog
        open={request !== null}
        onOpenChange={(open) => { if (!open) finish(false); }}
        title={request?.title ?? "Confirm action"}
        description={request?.description ?? ""}
        confirmLabel={request?.confirmLabel ?? "Continue"}
        cancelLabel={request?.cancelLabel ?? "Cancel"}
        onConfirm={() => finish(true)}
      />
    </ConfirmContext.Provider>
  );
}

export function useNexoraConfirm() {
  const context = React.useContext(ConfirmContext);
  if (!context) throw new Error("useNexoraConfirm must be used within NexoraConfirmProvider.");
  return context.confirm;
}
