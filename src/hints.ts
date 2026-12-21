export type Tone = "good" | "warn" | "bad";

export interface Hint {
  tone: Tone;
  label: string;
  title: string;
}

// Common guidance: titles around 30 to 60 characters, descriptions around 120 to 160.
export function titleHint(title: string | null): Hint {
  if (!title) return { tone: "bad", label: "Missing", title: "This page has no title." };
  const n = title.length;
  if (n < 30) return { tone: "warn", label: "Short", title: "Titles are usually 30 to 60 characters." };
  if (n > 60) return { tone: "warn", label: "Long", title: "Over 60 characters, so Google may cut it off." };
  return { tone: "good", label: "Good", title: "Between 30 and 60 characters." };
}

export function descriptionHint(description: string | null): Hint {
  if (!description) return { tone: "bad", label: "Missing", title: "This page has no meta description." };
  const n = description.length;
  if (n < 120) return { tone: "warn", label: "Short", title: "Descriptions are usually 120 to 160 characters." };
  if (n > 160) return { tone: "warn", label: "Long", title: "Over 160 characters, so Google may cut it off." };
  return { tone: "good", label: "Good", title: "Between 120 and 160 characters." };
}

export function h1Hint(count: number): Hint {
  if (count === 0) return { tone: "bad", label: "Missing", title: "This page has no H1." };
  if (count === 1) return { tone: "good", label: "Good", title: "One H1, as expected." };
  return { tone: "warn", label: `${count} H1s`, title: "Pages usually have one H1." };
}
