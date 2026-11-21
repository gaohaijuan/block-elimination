import { CLOUD_ENV_ID } from './cloud.ts';

/** Enable only after deploying the leaderboard cloud function to your own AppID (same cloud environment as the ads). */
export type LeaderboardConfig = {
  enabled: boolean;
  environmentId: string;
  functionName: string;
  friendsOpenData: boolean;
};

export const LEADERBOARD_CONFIG: LeaderboardConfig = {
  enabled: false,
  environmentId: CLOUD_ENV_ID,
  functionName: 'leaderboard',
  friendsOpenData: false,
};
