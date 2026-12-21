import { useEffect, useState } from "react";

export type CreatorNetworkInformation = {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (type: "change", listener: () => void) => void;
  removeEventListener?: (type: "change", listener: () => void) => void;
};

export type CreatorPreviewSettings = {
  videoPreload: "none" | "metadata";
  posterWidth: number;
  label: "Data saver is on" | "Standard preview quality";
};

export function getCreatorPreviewSettings(
  connection?: Pick<CreatorNetworkInformation, "saveData" | "effectiveType"> | null,
): CreatorPreviewSettings {
  const dataSaver = Boolean(
    connection?.saveData ||
    connection?.effectiveType === "slow-2g" ||
    connection?.effectiveType === "2g",
  );

  return dataSaver
    ? { videoPreload: "none", posterWidth: 480, label: "Data saver is on" }
    : { videoPreload: "metadata", posterWidth: 960, label: "Standard preview quality" };
}

function getNetworkInformation(): CreatorNetworkInformation | undefined {
  if (typeof navigator === "undefined") return undefined;
  return (navigator as Navigator & { connection?: CreatorNetworkInformation }).connection;
}

export function useCreatorPreviewSettings(): CreatorPreviewSettings {
  const [settings, setSettings] = useState<CreatorPreviewSettings>(() =>
    getCreatorPreviewSettings(),
  );

  useEffect(() => {
    const connection = getNetworkInformation();
    const update = () => setSettings(getCreatorPreviewSettings(connection));
    update();
    connection?.addEventListener?.("change", update);
    return () => connection?.removeEventListener?.("change", update);
  }, []);

  return settings;
}
