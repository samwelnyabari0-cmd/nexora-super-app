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

export function getCreatorProfileReadiness(_input: CreatorProfileReadinessInput): CreatorProfileReadiness {
  return { tasks: [], completed: 0, total: 0, percent: 0 };
}
