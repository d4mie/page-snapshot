export type Tone = "good" | "warn" | "bad";

export interface Hint {
  tone: Tone;
  label: string;
}

// Common guidance: titles around 30 to 60 characters, descriptions around 120 to 160.
export function titleHint(title: string | null): Hint {
  if (!title) return { tone: "bad", label: "Missing" };
  const n = title.length;
  if (n < 30) return { tone: "warn", label: "Short, under 30" };
  if (n > 60) return { tone: "warn", label: "Long, may be cut off in Google" };
  return { tone: "good", label: "Good length" };
}

export function descriptionHint(description: string | null): Hint {
  if (!description) return { tone: "bad", label: "Missing" };
  const n = description.length;
  if (n < 120) return { tone: "warn", label: "Short, under 120" };
  if (n > 160) return { tone: "warn", label: "Long, may be cut off in Google" };
  return { tone: "good", label: "Good length" };
}

export function h1Hint(count: number): Hint {
  if (count === 0) return { tone: "bad", label: "No H1 found" };
  if (count === 1) return { tone: "good", label: "One H1, as expected" };
  return { tone: "warn", label: `${count} H1s, usually there's one` };
}
