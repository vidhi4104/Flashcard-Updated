import { useState, useEffect } from 'react';
import { Clock, FileText, Play, CheckCircle, Target, Trash2, TrendingUp, Calendar } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Progress } from './ui/progress';
import { getActivities, formatRelativeTime, getActivityColor, clearActivities, type Activity, calculateStudyProgress } from '../utils/activityHelper';
import { toast } from 'sonner@2.0.3';

export function ActivityFeed() {
  const [activities, setActivities] = useState<Activity[]>([]);

  useEffect(() => {
    loadActivities();
    
    // Refresh every 5 seconds
    const interval = setInterval(loadActivities, 5000);
    return () => clearInterval(interval);
  }, []);

  const loadActivities = () => {
    const allActivities = getActivities();
    setActivities(allActivities);
  };

  const handleClearHistory = () => {
    if (confirm('Are you sure you want to clear all activity history?')) {
      clearActivities();
      setActivities([]);
      toast.success('Activity history cleared');
    }
  };

  const getActivityIcon = (type: string) => {
    switch (type) {
      case 'deck_created':
      case 'deck_uploaded':
        return FileText;
      case 'study_session_started':
        return Play;
      case 'study_session_completed':
        return CheckCircle;
      case 'cards_reviewed':
        return Target;
      default:
        return Clock;
    }
  };

  const groupByDate = (activities: Activity[]) => {
    const groups: { [key: string]: Activity[] } = {};
    
    activities.forEach(activity => {
      const date = new Date(activity.timestamp);
      const today = new Date();
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      
      let dateKey: string;
      if (date.toDateString() === today.toDateString()) {
        dateKey = 'Today';
      } else if (date.toDateString() === yesterday.toDateString()) {
        dateKey = 'Yesterday';
      } else {
        dateKey = date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
      }
      
      if (!groups[dateKey]) {
        groups[dateKey] = [];
      }
      groups[dateKey].push(activity);
    });
    
    return groups;
  };

  const groupedActivities = groupByDate(activities);

  return (
    <div className="p-4 md:p-8 overflow-y-auto h-full bg-light-bg animate-in fade-in-0 slide-in-from-bottom-4 duration-700">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-gradient-to-br from-blue-100 to-purple-100 rounded-xl">
                <TrendingUp className="w-6 h-6 text-blue-600" />
              </div>
              <div>
                <h1 className="text-light-primary">Activity History</h1>
                <p className="text-light-secondary">Track your learning journey</p>
              </div>
            </div>
            {activities.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleClearHistory}
                className="gap-2"
              >
                <Trash2 className="w-4 h-4" />
                Clear History
              </Button>
            )}
          </div>
        </div>

        {/* Stats Summary */}
        {activities.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
            <Card className="border-blue-200/50">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-blue-100 rounded-lg">
                    <FileText className="w-5 h-5 text-blue-600" />
                  </div>
                  <div>
                    <p className="text-2xl text-light-primary">
                      {activities.filter(a => a.type === 'deck_created' || a.type === 'deck_uploaded').length}
                    </p>
                    <p className="text-xs text-light-secondary">Decks Created</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-green-200/50">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-green-100 rounded-lg">
                    <CheckCircle className="w-5 h-5 text-green-600" />
                  </div>
                  <div>
                    <p className="text-2xl text-light-primary">
                      {activities.filter(a => a.type === 'study_session_completed').length}
                    </p>
                    <p className="text-xs text-light-secondary">Sessions Completed</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-purple-200/50">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-purple-100 rounded-lg">
                    <Target className="w-5 h-5 text-purple-600" />
                  </div>
                  <div>
                    <p className="text-2xl text-light-primary">
                      {activities.reduce((sum, a) => sum + (a.metadata?.cardCount || 0), 0)}
                    </p>
                    <p className="text-xs text-light-secondary">Total Cards Studied</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Activity Timeline */}
        {activities.length === 0 ? (
          <Card className="shadow-xl border-0">
            <CardContent className="py-16">
              <div className="text-center text-gray-500">
                <Calendar className="w-16 h-16 mx-auto mb-4 text-gray-400" />
                <h3 className="text-lg mb-2">No Activity Yet</h3>
                <p className="text-sm">
                  Start creating decks and studying to see your activity here!
                </p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            {Object.entries(groupedActivities).map(([date, dateActivities]) => (
              <div key={date}>
                <div className="flex items-center gap-2 mb-4">
                  <Calendar className="w-4 h-4 text-gray-400" />
                  <h2 className="text-sm text-light-secondary">{date}</h2>
                  <div className="flex-1 h-px bg-gray-200" />
                </div>
                
                <div className="space-y-3">
                  {dateActivities.map((activity, index) => {
                    const colorClass = getActivityColor(activity.type);
                    const iconBgColor = {
                      blue: 'bg-blue-100',
                      purple: 'bg-purple-100',
                      green: 'bg-green-100',
                      orange: 'bg-orange-100',
                      gray: 'bg-gray-100'
                    }[colorClass];
                    
                    const iconTextColor = {
                      blue: 'text-blue-600',
                      purple: 'text-purple-600',
                      green: 'text-green-600',
                      orange: 'text-orange-600',
                      gray: 'text-gray-600'
                    }[colorClass];

                    const borderColor = {
                      blue: 'border-blue-200/50',
                      purple: 'border-purple-200/50',
                      green: 'border-green-200/50',
                      orange: 'border-orange-200/50',
                      gray: 'border-gray-200'
                    }[colorClass];

                    const ActivityIcon = getActivityIcon(activity.type);

                    return (
                      <Card 
                        key={activity.id}
                        className={`${borderColor} hover:shadow-lg transition-all duration-300 animate-in fade-in-0 slide-in-from-left-4`}
                        style={{ animationDelay: `${index * 50}ms` }}
                      >
                        <CardContent className="p-4">
                          <div className="flex items-start gap-4">
                            <div className={`p-3 rounded-xl ${iconBgColor} flex-shrink-0`}>
                              <ActivityIcon className={`w-5 h-5 ${iconTextColor}`} />
                            </div>
                            
                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2 mb-1">
                                <h3 className="text-light-primary font-medium">
                                  {activity.title}
                                </h3>
                                <span className="text-xs text-gray-400 whitespace-nowrap">
                                  {formatRelativeTime(activity.timestamp)}
                                </span>
                              </div>
                              
                              <p className="text-sm text-light-secondary mb-2">
                                {activity.description}
                              </p>
                              
                              <div className="flex flex-wrap items-center gap-2">
                                {activity.metadata?.cardCount && (
                                  <Badge variant="outline" className="text-xs">
                                    {activity.metadata.cardCount} cards
                                  </Badge>
                                )}
                                {activity.metadata?.accuracy !== undefined && (
                                  <Badge 
                                    variant="outline" 
                                    className={`text-xs ${
                                      activity.metadata.accuracy >= 80 
                                        ? 'bg-green-50 text-green-700 border-green-200' 
                                        : activity.metadata.accuracy >= 60
                                        ? 'bg-yellow-50 text-yellow-700 border-yellow-200'
                                        : 'bg-red-50 text-red-700 border-red-200'
                                    }`}
                                  >
                                    {activity.metadata.accuracy}% accuracy
                                  </Badge>
                                )}
                                {activity.metadata?.duration && (
                                  <Badge variant="outline" className="text-xs">
                                    {activity.metadata.duration} min
                                  </Badge>
                                )}
                              </div>

                              {activity.metadata && (activity.metadata.accuracy !== undefined || activity.metadata.cardCount) && (
                                <Progress 
                                  value={calculateStudyProgress(activity.metadata)} 
                                  className="h-1.5 mt-3" 
                                />
                              )}
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
