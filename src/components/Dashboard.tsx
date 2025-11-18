import { useEffect, useState } from 'react';
import { Plus, Play, Clock, Award, TrendingUp, BookOpen, Zap, FileText, CheckCircle, Target } from 'lucide-react';
import { RippleButton } from './RippleButton';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Progress } from './ui/progress';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { deckAPI, cardAPI } from '../utils/api';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner@2.0.3';
import { getRecentActivities, formatRelativeTime, getActivityColor, type Activity, calculateStudyProgress } from '../utils/activityHelper';
import { getAllStats } from '../utils/statsHelper';

export function Dashboard({ onNavigate }: { onNavigate: (page: string) => void }) {
  const { user } = useAuth();
  const [decks, setDecks] = useState<any[]>([]);
  const [recentCards, setRecentCards] = useState<any[]>([]);
  const [recentActivities, setRecentActivities] = useState<Activity[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadDashboardData();
    loadRecentActivities();
    
    // Refresh activities every 10 seconds to catch new ones
    const interval = setInterval(loadRecentActivities, 10000);
    return () => clearInterval(interval);
  }, []);

  const loadRecentActivities = () => {
    const activities = getRecentActivities(5);
    setRecentActivities(activities);
  };

  const loadDashboardData = async () => {
    try {
      setIsLoading(true);
      const decksResponse = await deckAPI.getAll();
      
      if (decksResponse.success) {
        setDecks(decksResponse.decks || []);
        
        // Load recent cards from first deck
        if (decksResponse.decks && decksResponse.decks.length > 0) {
          const cardsResponse = await cardAPI.getForDeck(decksResponse.decks[0].deckId);
          if (cardsResponse.success) {
            setRecentCards((cardsResponse.cards || []).slice(0, 3));
          }
        }
      }
    } catch (error: any) {
      console.error('Error loading dashboard data:', error);
      toast.error('Failed to load dashboard data');
    } finally {
      setIsLoading(false);
    }
  };

  // Get dynamic stats
  const dynamicStats = getAllStats();
  
  const stats = {
    totalDecks: dynamicStats.totalDecks,
    totalCards: dynamicStats.totalCards,
    studyStreak: dynamicStats.studyStreak,
    level: dynamicStats.level,
    cardsStudiedToday: dynamicStats.cardsStudiedToday,
    sessionsCompleted: dynamicStats.sessionsCompleted,
    averageAccuracy: dynamicStats.averageAccuracy,
  };

  return (
    <div className="p-4 md:p-8 overflow-y-auto h-full animate-in fade-in-0 slide-in-from-bottom-4 duration-700">
      <div className="max-w-7xl mx-auto">
        {/* Stats Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6 mb-6 md:mb-8">
          <Card className="border-blue-200/50 shadow-lg shadow-blue-100/20 hover:shadow-xl hover:shadow-blue-200/30 hover:scale-105 transition-all duration-300 group cursor-pointer">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <BookOpen className="w-5 h-5 text-blue-600" />
                <Badge variant="secondary" className="bg-blue-100 text-blue-700">Active</Badge>
              </div>
              <CardTitle className="text-3xl">{stats.totalDecks}</CardTitle>
              <CardDescription>Total Decks</CardDescription>
            </CardHeader>
          </Card>

          <Card className="border-purple-200/50 shadow-lg shadow-purple-100/20 hover:shadow-xl hover:shadow-purple-200/30 hover:scale-105 transition-all duration-300 group cursor-pointer">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <Zap className="w-5 h-5 text-purple-600" />
                <Badge variant="secondary" className="bg-purple-100 text-purple-700">Growing</Badge>
              </div>
              <CardTitle className="text-3xl">{stats.totalCards}</CardTitle>
              <CardDescription>Flashcards</CardDescription>
            </CardHeader>
          </Card>

          <Card className="border-orange-200/50 shadow-lg shadow-orange-100/20 hover:shadow-xl hover:shadow-orange-200/30 hover:scale-105 transition-all duration-300 group cursor-pointer">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <TrendingUp className="w-5 h-5 text-orange-600" />
                <Badge variant="secondary" className="bg-orange-100 text-orange-700">🔥 Hot</Badge>
              </div>
              <CardTitle className="text-3xl">{stats.studyStreak}</CardTitle>
              <CardDescription>Day Streak</CardDescription>
            </CardHeader>
          </Card>

          <Card className="border-green-200/50 shadow-lg shadow-green-100/20 hover:shadow-xl hover:shadow-green-200/30 hover:scale-105 transition-all duration-300 group cursor-pointer">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <Award className="w-5 h-5 text-green-600" />
                <Badge variant="secondary" className="bg-green-100 text-green-700">Rising</Badge>
              </div>
              <CardTitle className="text-3xl">{stats.level}</CardTitle>
              <CardDescription>Current Level</CardDescription>
            </CardHeader>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 md:gap-8">
          {/* Quick Actions */}
          <div className="lg:col-span-2">
            <Card className="shadow-xl border-0">
              <CardHeader>
                <CardTitle>Quick Actions</CardTitle>
                <CardDescription>Get started with your learning journey</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <RippleButton
                  onClick={() => onNavigate('Upload Studio')}
                  className="w-full bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white py-6 rounded-xl shadow-lg hover:shadow-xl transition-all duration-300 group"
                >
                  <div className="flex items-center justify-between w-full">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-white/10 rounded-lg">
                        <Plus className="w-5 h-5" />
                      </div>
                      <div className="text-left">
                        <p className="font-semibold">Create New Deck</p>
                        <p className="text-xs text-blue-100">Upload files or create manually</p>
                      </div>
                    </div>
                  </div>
                </RippleButton>

                <RippleButton
                  onClick={() => onNavigate('Study Mode')}
                  className="w-full bg-gradient-to-r from-purple-600 to-purple-700 hover:from-purple-700 hover:to-purple-800 text-white py-6 rounded-xl shadow-lg hover:shadow-xl transition-all duration-300"
                >
                  <div className="flex items-center justify-between w-full">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-white/10 rounded-lg">
                        <Play className="w-5 h-5" />
                      </div>
                      <div className="text-left">
                        <p className="font-semibold">Start Studying</p>
                        <p className="text-xs text-purple-100">Review your flashcards</p>
                      </div>
                    </div>
                    <Badge className="bg-white/20 text-white border-0">
                      {stats.totalCards} cards
                    </Badge>
                  </div>
                </RippleButton>

              </CardContent>
            </Card>
          </div>

          {/* Recent Activity */}
          <div>
            <Card className="shadow-xl border-0">
              <CardHeader>
                <CardTitle>Recent Activity</CardTitle>
                <CardDescription>Your latest actions and study sessions</CardDescription>
              </CardHeader>
              <CardContent>
                {isLoading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="animate-pulse">
                        <div className="h-4 bg-gray-200 rounded w-3/4 mb-2"></div>
                        <div className="h-3 bg-gray-200 rounded w-1/2"></div>
                      </div>
                    ))}
                  </div>
                ) : recentActivities.length > 0 ? (
                  <div className="space-y-3">
                    {recentActivities.map((activity, index) => {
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

                      const ActivityIcon = {
                        deck_created: FileText,
                        deck_uploaded: FileText,
                        study_session_started: Play,
                        study_session_completed: CheckCircle,
                        cards_reviewed: Target
                      }[activity.type] || Clock;

                      return (
                        <div
                          key={activity.id}
                          className="p-3 rounded-lg border border-gray-200 hover:bg-gray-50 transition-all duration-300 hover:shadow-md cursor-pointer animate-in fade-in-0 slide-in-from-bottom-2"
                          style={{ animationDelay: `${index * 100}ms` }}
                        >
                          <div className="flex items-start gap-3">
                            <div className={`p-2 rounded-lg ${iconBgColor} flex-shrink-0`}>
                              <ActivityIcon className={`w-4 h-4 ${iconTextColor}`} />
                            </div>
                            <div className="flex-1 min-w-0">
                              <h4 className="text-sm font-semibold text-gray-900 truncate">
                                {activity.title}
                              </h4>
                              <p className="text-xs text-gray-500 mt-0.5 truncate">
                                {activity.description}
                              </p>
                              <div className="flex items-center gap-2 mt-1.5">
                                <span className="text-xs text-gray-400">
                                  {formatRelativeTime(activity.timestamp)}
                                </span>
                                {activity.metadata?.cardCount && (
                                  <>
                                    <span className="text-gray-300">•</span>
                                    <span className="text-xs text-gray-500">
                                      {activity.metadata.cardCount} cards
                                    </span>
                                  </>
                                )}
                                {activity.metadata?.accuracy !== undefined && (
                                  <>
                                    <span className="text-gray-300">•</span>
                                    <span className="text-xs text-green-600 font-medium">
                                      {activity.metadata.accuracy}% accuracy
                                    </span>
                                  </>
                                )}
                              </div>
                              {activity.metadata && (activity.metadata.accuracy !== undefined || activity.metadata.cardCount) && (
                                <Progress 
                                  value={calculateStudyProgress(activity.metadata)} 
                                  className="h-1 mt-2" 
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-8 text-gray-500">
                    <Clock className="w-12 h-12 mx-auto mb-3 text-gray-400" />
                    <p className="text-sm">No recent activity</p>
                    <p className="text-xs mt-1">Create a deck or start studying!</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Study Schedule */}
        <div className="mt-6 md:mt-8">
          <Card className="shadow-xl border-0">
            <CardHeader>
              <CardTitle>Today's Study Plan</CardTitle>
              <CardDescription>Recommended cards to review</CardDescription>
            </CardHeader>
            <CardContent>
              {stats.totalCards === 0 ? (
                <div className="text-center py-12">
                  <div className="w-16 h-16 bg-gradient-to-br from-blue-100 to-purple-100 rounded-full flex items-center justify-center mx-auto mb-4">
                    <BookOpen className="w-8 h-8 text-blue-600" />
                  </div>
                  <h3 className="text-lg mb-2">No cards yet</h3>
                  <p className="text-sm text-gray-600 mb-6">
                    Create your first deck to start your learning journey!
                  </p>
                  <Button
                    onClick={() => onNavigate('Upload Studio')}
                    className="bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700"
                  >
                    <Plus className="w-4 h-4 mr-2" />
                    Create First Deck
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 bg-gradient-to-br from-red-50 to-red-100 rounded-lg border border-red-200">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm text-red-700">Due Now</span>
                      <Badge className="bg-red-600 text-white">Urgent</Badge>
                    </div>
                    <p className="text-3xl text-red-900">0</p>
                  </div>
                  <div className="p-4 bg-gradient-to-br from-yellow-50 to-yellow-100 rounded-lg border border-yellow-200">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm text-yellow-700">Due Today</span>
                      <Badge className="bg-yellow-600 text-white">Soon</Badge>
                    </div>
                    <p className="text-3xl text-yellow-900">0</p>
                  </div>
                  <div className="p-4 bg-gradient-to-br from-green-50 to-green-100 rounded-lg border border-green-200">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm text-green-700">Learned</span>
                      <Badge className="bg-green-600 text-white">Done</Badge>
                    </div>
                    <p className="text-3xl text-green-900">{stats.totalCards}</p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}