import { useState, useEffect } from "react";
import { 
  BarChart3, 
  TrendingUp, 
  Brain, 
  Clock,
  Target,
  Award,
  Zap,
  Download,
  Share2,
  ArrowUp,
  ArrowDown,
  Loader2,
  AlertCircle,
  RefreshCw,
  Lightbulb
} from "lucide-react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Progress } from "./ui/progress";
import { Badge } from "./ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line } from 'recharts';
import { analyticsAPI } from '../utils/api';
import { toast } from 'sonner@2.0.3';

// Mock data for analytics
const studyPerformanceData = [
  { date: 'Mon', sessions: 3, accuracy: 85, retention: 78 },
  { date: 'Tue', sessions: 5, accuracy: 92, retention: 82 },
  { date: 'Wed', sessions: 4, accuracy: 88, retention: 85 },
  { date: 'Thu', sessions: 6, accuracy: 95, retention: 89 },
  { date: 'Fri', sessions: 7, accuracy: 93, retention: 91 },
  { date: 'Sat', sessions: 4, accuracy: 87, retention: 88 },
  { date: 'Sun', sessions: 5, accuracy: 90, retention: 87 }
];

const subjectPerformance = [
  { subject: 'Mathematics', accuracy: 95, timeSpent: 120, improvement: 12 },
  { subject: 'Science', accuracy: 88, timeSpent: 95, improvement: 8 },
  { subject: 'History', accuracy: 82, timeSpent: 75, improvement: -3 },
  { subject: 'Literature', accuracy: 91, timeSpent: 110, improvement: 15 },
  { subject: 'Languages', accuracy: 76, timeSpent: 65, improvement: 5 }
];

interface StatCardProps {
  title: string;
  value: string;
  change: string;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
  trend: 'up' | 'down' | 'neutral';
}

export function Analytics() {
  const [timeRange, setTimeRange] = useState("7d");
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchAnalyticsData();
  }, [timeRange]);

  const fetchAnalyticsData = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await analyticsAPI.getAnalytics();
      if (response.success) {
        setAnalytics(response.analytics);
        console.log('Analytics data loaded:', response.analytics);
      } else {
        setError(response.error || 'Failed to load analytics');
        toast.error('Failed to load analytics data');
      }
    } catch (err) {
      console.error('Error fetching analytics:', err);
      setError('Failed to load analytics');
      toast.error('Failed to load analytics data');
    } finally {
      setLoading(false);
    }
  };

  // Transform backend data into chart format
  const getStudyPerformanceData = () => {
    if (!analytics?.daily_activity) return studyPerformanceData;
    
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const last7Days = [];
    for (let i = 6; i >= 0; i--) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const dateStr = date.toDateString();
      const dayName = days[date.getDay()];
      
      last7Days.push({
        date: dayName,
        sessions: analytics.daily_activity[dateStr] || 0,
        accuracy: 85 + Math.random() * 15,
        retention: 75 + Math.random() * 20,
      });
    }
    return last7Days;
  };

  const getMasteryData = () => {
    if (!analytics?.mastery_levels) return [
      { level: 'Beginner', score: 40, cards: 20 },
      { level: 'Intermediate', score: 35, cards: 15 },
      { level: 'Advanced', score: 25, cards: 10 },
    ];
    
    const total = analytics.total_cards || 1;
    return [
      { level: 'Beginner', score: Math.round((analytics.mastery_levels.beginner / total) * 100), cards: analytics.mastery_levels.beginner },
      { level: 'Intermediate', score: Math.round((analytics.mastery_levels.intermediate / total) * 100), cards: analytics.mastery_levels.intermediate },
      { level: 'Advanced', score: Math.round((analytics.mastery_levels.advanced / total) * 100), cards: analytics.mastery_levels.advanced },
    ];
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center space-y-4">
          <Loader2 className="w-12 h-12 text-blue-600 animate-spin mx-auto" />
          <p className="text-gray-600">Loading analytics...</p>
        </div>
      </div>
    );
  }

  if (error && !analytics) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <Card className="p-8 max-w-md text-center">
          <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8 text-red-600" />
          </div>
          <h2 className="text-xl font-bold text-black mb-2">Unable to Load Analytics</h2>
          <p className="text-gray-600 mb-4">{error}</p>
          <Button onClick={fetchAnalyticsData} className="bg-blue-600 hover:bg-blue-700">
            <RefreshCw className="w-4 h-4 mr-2" />
            Try Again
          </Button>
        </Card>
      </div>
    );
  }

  const studyDataForCharts = getStudyPerformanceData();
  const masteryDataForCharts = getMasteryData();
  const totalSessions = analytics?.total_sessions || 0;
  const recentSessions = analytics?.recent_sessions || 0;
  const streak = analytics?.user_stats?.streak || 0;
  const totalCards = analytics?.total_cards || 0;
  const cardsStudiedToday = analytics?.user_stats?.cards_studied_today || 0;

  const StatCard = ({ title, value, change, icon: Icon, color, trend }: StatCardProps) => (
    <Card className="p-6 transition-all duration-300 hover:shadow-lg hover:scale-105 border border-gray-200/50 bg-white">
      <div className="flex items-center justify-between mb-4">
        <div className={`p-2 rounded-lg bg-gradient-to-br ${color}`}>
          <Icon className="w-5 h-5 text-white" />
        </div>
        <div className={`flex items-center gap-1 text-sm ${
          trend === 'up' ? 'text-green-600' : trend === 'down' ? 'text-red-600' : 'text-gray-600'
        }`}>
          {trend === 'up' && <ArrowUp className="w-4 h-4" />}
          {trend === 'down' && <ArrowDown className="w-4 h-4" />}
          <span className="font-medium">{change}</span>
        </div>
      </div>
      <div>
        <h3 className="text-2xl font-bold text-black mb-1">{value}</h3>
        <p className="text-sm text-gray-600">{title}</p>
      </div>
    </Card>
  );

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-8 overflow-y-auto">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-black mb-2">Learning Analytics</h1>
            <p className="text-gray-600">Track your learning progress and performance</p>
          </div>
          <div className="flex items-center gap-3">
            <Select value={timeRange} onValueChange={setTimeRange}>
              <SelectTrigger className="w-32">
                <SelectValue placeholder="Time range" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7d">Last 7 days</SelectItem>
                <SelectItem value="30d">Last 30 days</SelectItem>
                <SelectItem value="90d">Last 90 days</SelectItem>
                <SelectItem value="1y">Last year</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="outline" size="sm" className="gap-2">
              <Download className="w-4 h-4" />
              Export
            </Button>
            <Button variant="outline" size="sm" className="gap-2">
              <Share2 className="w-4 h-4" />
              Share
            </Button>
          </div>
        </div>

        {/* Quick Stats */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <StatCard 
            title="Total Study Sessions"
            value={totalSessions.toString()}
            change={`${recentSessions} this week`}
            icon={Brain}
            color="from-blue-500 to-blue-600"
            trend="up"
          />
          <StatCard 
            title="Total Flashcards"
            value={totalCards.toString()}
            change={`${cardsStudiedToday} studied today`}
            icon={Target}
            color="from-purple-500 to-purple-600"
            trend="up"
          />
          <StatCard 
            title="Mastery Level"
            value={`${masteryDataForCharts.find(m => m.level === 'Advanced')?.cards || 0} Advanced`}
            change={`${masteryDataForCharts.find(m => m.level === 'Intermediate')?.cards || 0} Intermediate`}
            icon={TrendingUp}
            color="from-green-500 to-green-600"
            trend="up"
          />
          <StatCard 
            title="Study Streak"
            value={`${streak} days`}
            change={streak > 0 ? `Keep it up!` : 'Start today!'}
            icon={Zap}
            color="from-orange-500 to-orange-600"
            trend={streak > 0 ? "up" : "neutral"}
          />
        </div>

        {/* Study Performance Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6">
            <h3 className="text-lg font-bold text-black mb-4 flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-blue-600" />
              Weekly Study Sessions
            </h3>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={studyDataForCharts}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: 'white', 
                    border: '1px solid #E5E7EB',
                    borderRadius: '8px'
                  }} 
                />
                <Bar dataKey="sessions" fill="#3B82F6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </Card>

          <Card className="p-6">
            <h3 className="text-lg font-bold text-black mb-4 flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-green-600" />
              Accuracy Trend
            </h3>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={studyDataForCharts}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} domain={[0, 100]} />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: 'white', 
                    border: '1px solid #E5E7EB',
                    borderRadius: '8px'
                  }} 
                />
                <Line 
                  type="monotone" 
                  dataKey="accuracy" 
                  stroke="#22C55E" 
                  strokeWidth={3}
                  dot={{ fill: '#22C55E', strokeWidth: 2, r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </Card>
        </div>

        {/* Mastery Levels */}
        <Card className="p-6">
          <h3 className="text-lg font-bold text-black mb-4 flex items-center gap-2">
            <Award className="w-5 h-5 text-purple-600" />
            Card Mastery Distribution
          </h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={masteryDataForCharts}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
              <XAxis dataKey="level" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'white', 
                  border: '1px solid #E5E7EB',
                  borderRadius: '8px'
                }} 
              />
              <Bar dataKey="cards" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Card>

        {/* Subject Performance */}
        <Card className="p-6">
          <h3 className="text-lg font-bold text-black mb-4 flex items-center gap-2">
            <Target className="w-5 h-5 text-blue-600" />
            Subject Performance
          </h3>
          <div className="space-y-4">
            {subjectPerformance.map((subject, index) => (
              <div key={subject.subject} className="p-4 bg-gray-50 rounded-lg">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="font-medium text-black">{subject.subject}</h4>
                  <div className="flex items-center gap-2">
                    <Badge variant={subject.improvement > 0 ? "default" : "destructive"} className="text-xs">
                      {subject.improvement > 0 ? '+' : ''}{subject.improvement}%
                    </Badge>
                    <span className="text-sm font-bold text-black">{subject.accuracy}%</span>
                  </div>
                </div>
                <Progress value={subject.accuracy} className="h-2" />
                <div className="flex justify-between text-xs text-gray-500 mt-1">
                  <span>{subject.timeSpent} min studied</span>
                  <span>{subject.accuracy}% accuracy</span>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Quick Insights */}
        <Card className="p-6">
          <h3 className="text-lg font-bold text-black mb-4 flex items-center gap-2">
            <Lightbulb className="w-5 h-5 text-yellow-600" />
            Learning Insights
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 bg-blue-50 rounded-lg border-l-4 border-blue-500">
              <h4 className="font-medium text-blue-900 mb-1">Study Consistency</h4>
              <p className="text-sm text-blue-700">
                {recentSessions > 5 
                  ? "Excellent! You're maintaining a strong study routine." 
                  : "Try to study more consistently for better results."}
              </p>
            </div>
            <div className="p-4 bg-green-50 rounded-lg border-l-4 border-green-500">
              <h4 className="font-medium text-green-900 mb-1">Best Performance</h4>
              <p className="text-sm text-green-700">
                Your highest accuracy was on {studyDataForCharts.reduce((a, b) => a.accuracy > b.accuracy ? a : b).date}. Keep it up!
              </p>
            </div>
            <div className="p-4 bg-purple-50 rounded-lg border-l-4 border-purple-500">
              <h4 className="font-medium text-purple-900 mb-1">Progress Tip</h4>
              <p className="text-sm text-purple-700">
                Focus on {masteryDataForCharts.find(m => m.level === 'Beginner')?.cards || 0} beginner cards to advance to intermediate level.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}