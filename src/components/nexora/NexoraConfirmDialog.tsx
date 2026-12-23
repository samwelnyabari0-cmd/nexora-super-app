import * as React from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type NexoraConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  confirmDisabled?: boolean;
  children?: React.ReactNode;
};

/** Shared Aurora Glass confirmation surface for destructive actions. */
export function NexoraConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  onConfirm,
  confirmDisabled = false,
  children,
}: NexoraConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="z-[120] w-[calc(100%-2rem)] max-w-md overflow-hidden rounded-3xl border border-white/15 bg-slate-950/90 p-5 text-white shadow-[0_24px_90px_rgba(0,0,0,0.65)] backdrop-blur-2xl supports-[backdrop-filter]:bg-slate-950/75 sm:p-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.12),transparent_58%)]" />
        <div className="relative space-y-4">
          <AlertDialogHeader className="space-y-2 text-left">
            <AlertDialogTitle className="text-base font-semibold tracking-tight text-white">{title}</AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed text-slate-300">{description}</AlertDialogDescription>
          </AlertDialogHeader>
          {children}
          <AlertDialogFooter className="relative gap-2 sm:gap-2">
            <AlertDialogCancel className="mt-0 h-11 flex-1 rounded-xl border-white/15 bg-white/[0.06] text-slate-100 hover:bg-white/[0.12] hover:text-white">
              {cancelLabel}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={confirmDisabled}
              onClick={onConfirm}
              className="h-11 flex-1 rounded-xl border border-red-300/20 bg-red-500/90 font-semibold text-white shadow-[0_8px_28px_rgba(239,68,68,0.22)] hover:bg-red-500 focus:ring-red-400 disabled:pointer-events-none disabled:opacity-50"
            >
              {confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
