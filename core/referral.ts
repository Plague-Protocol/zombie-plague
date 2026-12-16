// What bringing a friend in pays (server/src/referrals.ts runs it); kept apart so the game can say it without the catalogue.
/**
 * Bringing a friend in. A new player who opens your challenge or invite link and signs in (within `newDays` of making
 * their account, before they have played `games` checked games) is yours: after their `games`-th checked game you get
 * `reward` ZP and they get `welcome`; if they beat your ghost's score you both get `beat` more. At most `perMonth`
 * rewards a referrer in 30 days (the friend's welcome is paid either way). None of it counts toward the daily cap.
 */
export const REFERRAL = { reward: 500, welcome: 250, beat: 100, games: 3, perMonth: 10, newDays: 7 } as const;
