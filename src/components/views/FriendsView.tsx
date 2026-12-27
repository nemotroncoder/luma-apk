import { Radio } from 'lucide-react';
import type { FriendActivityItem, FriendRecord, ProfileAppearance } from '../../types/music';
import { FriendsPanel } from '../FriendsPanel';

interface FriendsViewProps {
  currentUsername: string | null;
  friendRelations: FriendRecord[];
  friendActivity: FriendActivityItem[];
  friendAppearances?: Record<string, ProfileAppearance>;
  jamRoomCode: string | null;
  supabaseConfigured: boolean;
  onRefreshFriends: () => void;
  onOpenFriendCard?: (username: string, displayName: string, relationId?: string) => void;
  mutedFriends?: Set<string>;
  onOpenJam: () => void;
}

export function FriendsView({
  currentUsername,
  friendRelations,
  friendActivity,
  friendAppearances = {},
  jamRoomCode,
  supabaseConfigured,
  onRefreshFriends,
  onOpenFriendCard,
  mutedFriends,
  onOpenJam,
}: FriendsViewProps) {
  return (
    <div className="space-y-6 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
            Friends
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Add friends by username, manage requests, and see what they are playing live.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenJam}
          className="min-h-[44px] px-5 rounded-full bg-white/[0.1] border border-white/15 text-sm font-medium text-white hover:bg-white/[0.16] inline-flex items-center gap-2 luma-press shrink-0"
        >
          <Radio className="w-4 h-4" />
          {jamRoomCode ? `Open Jam · ${jamRoomCode}` : 'Start / Join Jam'}
        </button>
      </header>

      <FriendsPanel
        currentUsername={currentUsername}
        friendRelations={friendRelations}
        friendActivity={friendActivity}
        friendAppearances={friendAppearances}
        supabaseConfigured={supabaseConfigured}
        onRefreshFriends={onRefreshFriends}
        onOpenFriendCard={onOpenFriendCard}
        mutedFriends={mutedFriends}
      />
    </div>
  );
}
