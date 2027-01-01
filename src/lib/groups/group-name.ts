/** Group names: the rules the form and the API share. No server imports. */

/** Also a check constraint in migration 105. */
export const GROUP_NAME_MAX = 60;

export function tidyGroupName(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** What is wrong with a tidied name, in words the form can show, or null. The word filter is the API's. */
export function groupNameProblem(name: string): string | null {
  if (!name) return "Give your group a name.";
  // Counted in characters, as the database does, not UTF-16 units.
  if ([...name].length > GROUP_NAME_MAX) return `Group names can be at most ${GROUP_NAME_MAX} characters.`;
  return null;
}
