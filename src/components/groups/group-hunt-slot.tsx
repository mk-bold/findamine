/**
 * Where the hunt a group is playing now goes on the group page. Groups have no
 * hunt of their own yet, so this draws nothing until they do. Same contract as
 * GroupBoardSlot.
 */
export interface GroupHuntSlotProps {
  groupId: string;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- the prop is the contract for whoever fills this in
export function GroupHuntSlot(props: GroupHuntSlotProps): React.ReactNode {
  return null;
}
