/**
 * Where a group's weekly standings go on the group page. Issue #62 fills this
 * in; until then it draws nothing, not even an empty box. It gets only the
 * group's id so that the board can load, and hide, by itself. Bring your own
 * `mt-7` section, like the member list below it.
 */
export interface GroupBoardSlotProps {
  groupId: string;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- the prop is the contract for #62
export function GroupBoardSlot(props: GroupBoardSlotProps): React.ReactNode {
  return null;
}
