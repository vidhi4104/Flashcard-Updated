// Activity types
export type ActivityType = 
  | 'deck_created' 
  | 'study_session_started' 
  | 'study_session_completed'
  | 'cards_reviewed'
  | 'deck_uploaded';

export interface Activity {
  id: string;
  type: ActivityType;
  title: string;
  description: string;
  timestamp: Date;
  metadata?: {
    deckId?: string;
    deckName?: string;
    cardCount?: number;
    accuracy?: number;
    duration?: number;
  };
}

// Format timestamp to relative time (e.g., "2 hours ago", "Yesterday")
export function formatRelativeTime(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSeconds = Math.floor(diffMs / 1000);
  const diffMinutes = Math.floor(diffSeconds / 60);
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSeconds < 60) {
    return 'Just now';
  } else if (diffMinutes < 60) {
    return `${diffMinutes} ${diffMinutes === 1 ? 'minute' : 'minutes'} ago`;
  } else if (diffHours < 24) {
    return `${diffHours} ${diffHours === 1 ? 'hour' : 'hours'} ago`;
  } else if (diffDays === 1) {
    return 'Yesterday';
  } else if (diffDays < 7) {
    return `${diffDays} days ago`;
  } else if (diffDays < 30) {
    const weeks = Math.floor(diffDays / 7);
    return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;
  } else if (diffDays < 365) {
    const months = Math.floor(diffDays / 30);
    return `${months} ${months === 1 ? 'month' : 'months'} ago`;
  } else {
    const years = Math.floor(diffDays / 365);
    return `${years} ${years === 1 ? 'year' : 'years'} ago`;
  }
}

// Get activity icon color
export function getActivityColor(type: ActivityType): string {
  switch (type) {
    case 'deck_created':
    case 'deck_uploaded':
      return 'blue';
    case 'study_session_started':
      return 'purple';
    case 'study_session_completed':
      return 'green';
    case 'cards_reviewed':
      return 'orange';
    default:
      return 'gray';
  }
}

// Local storage key for activities
const ACTIVITIES_KEY = 'flashmind_recent_activities';

// Get all activities from localStorage
export function getActivities(): Activity[] {
  try {
    const stored = localStorage.getItem(ACTIVITIES_KEY);
    if (!stored) return [];
    
    const activities = JSON.parse(stored);
    // Convert timestamp strings back to Date objects
    return activities.map((activity: any) => ({
      ...activity,
      timestamp: new Date(activity.timestamp)
    }));
  } catch (error) {
    console.error('Error loading activities:', error);
    return [];
  }
}

// Save activities to localStorage
function saveActivities(activities: Activity[]): void {
  try {
    localStorage.setItem(ACTIVITIES_KEY, JSON.stringify(activities));
  } catch (error) {
    console.error('Error saving activities:', error);
  }
}

// Add a new activity
export function addActivity(
  type: ActivityType,
  title: string,
  description: string,
  metadata?: Activity['metadata']
): void {
  const activities = getActivities();
  
  const newActivity: Activity = {
    id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    type,
    title,
    description,
    timestamp: new Date(),
    metadata
  };
  
  // Add to beginning of array (most recent first)
  activities.unshift(newActivity);
  
  // Keep only last 50 activities
  const trimmedActivities = activities.slice(0, 50);
  
  saveActivities(trimmedActivities);
}

// Get recent activities (limit to n items)
export function getRecentActivities(limit: number = 10): Activity[] {
  const activities = getActivities();
  return activities.slice(0, limit);
}

// Clear all activities
export function clearActivities(): void {
  localStorage.removeItem(ACTIVITIES_KEY);
}

// Calculate study progress for a deck
export function calculateStudyProgress(metadata?: Activity['metadata']): number {
  if (!metadata?.cardCount) return 0;
  
  // If accuracy is available, use it
  if (metadata.accuracy !== undefined) {
    return metadata.accuracy;
  }
  
  // Otherwise, return a default progress
  return 0;
}
