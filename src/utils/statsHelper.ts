import { getActivities, type Activity } from './activityHelper';

export interface UserStats {
  studyStreak: number;
  totalCards: number;
  totalDecks: number;
  cardsStudiedToday: number;
  sessionsCompleted: number;
  averageAccuracy: number;
  totalStudyTime: number; // in minutes
  level: number;
  experiencePoints: number;
  nextLevelXP: number;
}

// Calculate study streak based on activities
export function calculateStudyStreak(): number {
  const activities = getActivities();
  const studyActivities = activities.filter(
    a => a.type === 'study_session_completed' || a.type === 'cards_reviewed'
  );

  if (studyActivities.length === 0) return 0;

  // Get unique study dates
  const studyDates = new Set<string>();
  studyActivities.forEach(activity => {
    const date = new Date(activity.timestamp);
    const dateKey = date.toDateString();
    studyDates.add(dateKey);
  });

  // Calculate streak (consecutive days)
  const sortedDates = Array.from(studyDates)
    .map(d => new Date(d))
    .sort((a, b) => b.getTime() - a.getTime()); // Most recent first

  if (sortedDates.length === 0) return 0;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  
  const mostRecent = new Date(sortedDates[0]);
  mostRecent.setHours(0, 0, 0, 0);

  // Check if most recent study was today or yesterday
  const daysDiff = Math.floor((today.getTime() - mostRecent.getTime()) / (1000 * 60 * 60 * 24));
  if (daysDiff > 1) return 0; // Streak broken

  // Count consecutive days
  let streak = 1;
  for (let i = 1; i < sortedDates.length; i++) {
    const currentDate = new Date(sortedDates[i - 1]);
    currentDate.setHours(0, 0, 0, 0);
    
    const previousDate = new Date(sortedDates[i]);
    previousDate.setHours(0, 0, 0, 0);
    
    const diff = Math.floor((currentDate.getTime() - previousDate.getTime()) / (1000 * 60 * 60 * 24));
    
    if (diff === 1) {
      streak++;
    } else {
      break;
    }
  }

  return streak;
}

// Calculate cards studied today
export function calculateCardsStudiedToday(): number {
  const activities = getActivities();
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return activities
    .filter(a => {
      const activityDate = new Date(a.timestamp);
      activityDate.setHours(0, 0, 0, 0);
      return activityDate.getTime() === today.getTime() && 
             (a.type === 'study_session_completed' || a.type === 'cards_reviewed');
    })
    .reduce((sum, a) => sum + (a.metadata?.cardCount || 0), 0);
}

// Calculate average accuracy from completed sessions
export function calculateAverageAccuracy(): number {
  const activities = getActivities();
  const completedSessions = activities.filter(
    a => a.type === 'study_session_completed' && a.metadata?.accuracy !== undefined
  );

  if (completedSessions.length === 0) return 0;

  const totalAccuracy = completedSessions.reduce(
    (sum, a) => sum + (a.metadata?.accuracy || 0), 
    0
  );

  return Math.round(totalAccuracy / completedSessions.length);
}

// Calculate total study time
export function calculateTotalStudyTime(): number {
  const activities = getActivities();
  return activities
    .filter(a => a.type === 'study_session_completed')
    .reduce((sum, a) => sum + (a.metadata?.duration || 0), 0);
}

// Calculate sessions completed
export function calculateSessionsCompleted(): number {
  const activities = getActivities();
  return activities.filter(a => a.type === 'study_session_completed').length;
}

// Calculate total decks created
export function calculateTotalDecks(): number {
  const activities = getActivities();
  const deckActivities = activities.filter(
    a => a.type === 'deck_created' || a.type === 'deck_uploaded'
  );
  
  // Get unique deck IDs
  const uniqueDecks = new Set<string>();
  deckActivities.forEach(a => {
    if (a.metadata?.deckId) {
      uniqueDecks.add(a.metadata.deckId);
    }
  });
  
  return uniqueDecks.size || deckActivities.length;
}

// Calculate total cards from deck creation activities
export function calculateTotalCards(): number {
  const activities = getActivities();
  const deckActivities = activities.filter(
    a => a.type === 'deck_uploaded' || a.type === 'deck_created'
  );
  
  return deckActivities.reduce((sum, a) => sum + (a.metadata?.cardCount || 0), 0);
}

// Calculate level based on experience points
export function calculateLevel(xp: number): number {
  // Level formula: level = floor(sqrt(xp / 100))
  // Level 1: 0 XP
  // Level 2: 100 XP
  // Level 3: 400 XP
  // Level 4: 900 XP
  // Level 5: 1600 XP
  return Math.floor(Math.sqrt(xp / 100)) + 1;
}

// Calculate experience points
export function calculateExperiencePoints(): number {
  const activities = getActivities();
  let xp = 0;

  activities.forEach(activity => {
    switch (activity.type) {
      case 'deck_uploaded':
      case 'deck_created':
        xp += 50; // 50 XP for creating a deck
        xp += (activity.metadata?.cardCount || 0) * 2; // 2 XP per card
        break;
      case 'study_session_completed':
        xp += 20; // 20 XP for completing a session
        xp += (activity.metadata?.cardCount || 0) * 3; // 3 XP per card studied
        // Bonus for high accuracy
        if (activity.metadata?.accuracy && activity.metadata.accuracy >= 90) {
          xp += 30; // Bonus for 90%+ accuracy
        } else if (activity.metadata?.accuracy && activity.metadata.accuracy >= 80) {
          xp += 20; // Bonus for 80%+ accuracy
        } else if (activity.metadata?.accuracy && activity.metadata.accuracy >= 70) {
          xp += 10; // Bonus for 70%+ accuracy
        }
        break;
      case 'study_session_started':
        xp += 5; // Small XP for starting a session
        break;
      default:
        break;
    }
  });

  return xp;
}

// Get XP needed for next level
export function getNextLevelXP(currentLevel: number): number {
  // XP needed for level n = (n - 1)^2 * 100
  return currentLevel * currentLevel * 100;
}

// Get all stats at once
export function getAllStats(): UserStats {
  const xp = calculateExperiencePoints();
  const level = calculateLevel(xp);
  const nextLevelXP = getNextLevelXP(level);

  return {
    studyStreak: calculateStudyStreak(),
    totalCards: calculateTotalCards(),
    totalDecks: calculateTotalDecks(),
    cardsStudiedToday: calculateCardsStudiedToday(),
    sessionsCompleted: calculateSessionsCompleted(),
    averageAccuracy: calculateAverageAccuracy(),
    totalStudyTime: calculateTotalStudyTime(),
    level,
    experiencePoints: xp,
    nextLevelXP
  };
}

// Get progress percentage to next level
export function getLevelProgress(currentXP: number, currentLevel: number): number {
  const currentLevelXP = (currentLevel - 1) * (currentLevel - 1) * 100;
  const nextLevelXP = currentLevel * currentLevel * 100;
  const xpInCurrentLevel = currentXP - currentLevelXP;
  const xpNeededForLevel = nextLevelXP - currentLevelXP;
  
  return Math.min(100, Math.round((xpInCurrentLevel / xpNeededForLevel) * 100));
}

// Format study time
export function formatStudyTime(minutes: number): string {
  if (minutes < 60) {
    return `${minutes}m`;
  }
  
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  
  if (mins === 0) {
    return `${hours}h`;
  }
  
  return `${hours}h ${mins}m`;
}
