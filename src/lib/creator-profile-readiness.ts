export type CreatorProfileLink = { title: string; url: string };
export type CreatorProfileReadinessInput = {
  displayName: string;
  handle: string;
  bio: string;
  avatarUrl: string | null;
  category: string;
  bioLinks: CreatorProfileLink[];
};
export type CreatorProfileReadinessTask = {
  id: string;
  label: string;
  complete: boolean;
  required: boolean;
};
export type CreatorProfileReadiness = {
  tasks: CreatorProfileReadinessTask[];
  completed: number;
  total: number;
  percent: number;
};

function hasValidPortfolioLink(links: CreatorProfileLink[]) {
  return links.some((link) => {
    if (!link.title.trim()) return false;
    try {
      const url = new URL(link.url);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch {
      return false;
    }
  });
}

export function getCreatorProfileReadiness(input: CreatorProfileReadinessInput): CreatorProfileReadiness {
  const normalizedHandle = input.handle.trim().replace(/^@+/, "");
  const tasks: CreatorProfileReadinessTask[] = [
    { id: "avatar", label: "Add a profile photo", complete: Boolean(input.avatarUrl?.trim()), required: false },
    { id: "display-name", label: "Use a recognisable display name", complete: input.displayName.trim().length >= 2, required: true },
    { id: "handle", label: "Choose a memorable handle", complete: /^[a-zA-Z0-9](?:[a-zA-Z0-9._]{1,28}[a-zA-Z0-9])$/.test(normalizedHandle), required: true },
    { id: "bio", label: "Explain what you create", complete: input.bio.trim().length >= 20, required: true },
    { id: "category", label: "Choose your creator category", complete: Boolean(input.category.trim()), required: true },
    { id: "portfolio-link", label: "Add a portfolio or destination link", complete: hasValidPortfolioLink(input.bioLinks), required: false },
  ];
  const completed = tasks.filter((task) => task.complete).length;
  return {
    tasks,
    completed,
    total: tasks.length,
    percent: Math.round((completed / tasks.length) * 100),
  };
}
