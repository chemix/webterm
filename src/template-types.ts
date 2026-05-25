export type Template = {
  id: number;
  label: string;
  command: string;
  description: string;
  example: string;
  category: string;
  tags: string[];
  shortcut: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
};

export type TemplateInput = {
  label: string;
  command: string;
  description?: string;
  example?: string;
  category?: string;
  tags?: string[];
  shortcut?: string | null;
};
