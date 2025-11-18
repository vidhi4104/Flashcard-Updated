import { useState, useEffect } from "react";
import { Clock, ChevronLeft, RotateCcw, CheckCircle, X, Trophy, Target, BookOpen, ArrowLeft, Play, Brain, Plus } from "lucide-react";
import { Button } from "./ui/button";
import { Progress } from "./ui/progress";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Badge } from "./ui/badge";
import { toast } from "sonner@2.0.3";
import { cardAPI, deckAPI, studyAPI } from "../utils/api";
import { addActivity } from "../utils/activityHelper";

interface Flashcard {
  id: string;
  question: string;
  answer: string;
  difficulty: 'easy' | 'medium' | 'hard';
  category: string;
  nextReview: Date;
  interval: number;
  repetitions: number;
  efactor: number;
}

interface StudySession {
  totalCards: number;
  currentCard: number;
  correctAnswers: number;
  startTime: Date;
  type: 'spaced' | 'category' | 'all';
  category?: string;
}

export function StudyMode() {
  const [currentView, setCurrentView] = useState<'overview' | 'categories' | 'session' | 'results'>('overview');
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [dueCards, setDueCards] = useState<Flashcard[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [studySession, setStudySession] = useState<StudySession | null>(null);
  const [currentSessionCards, setCurrentSessionCards] = useState<Flashcard[]>([]);
  const [sessionResults, setSessionResults] = useState<{
    correct: number;
    total: number;
    timeSpent: number;
    cardsReviewed: Flashcard[];
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isFlipping, setIsFlipping] = useState(false);

  useEffect(() => {
    loadFlashcards();
  }, []);

  const loadFlashcards = async () => {
    try {
      setIsLoading(true);
      
      const decksResponse = await deckAPI.getAll();
      
      if (!decksResponse.success || !decksResponse.decks || decksResponse.decks.length === 0) {
        setFlashcards([]);
        setDueCards([]);
        setCategories([]);
        setIsLoading(false);
        return;
      }

      const allCards: Flashcard[] = [];
      const categorySet = new Set<string>();

      for (const deck of decksResponse.decks) {
        const cardsResponse = await cardAPI.getForDeck(deck.id);
        
        if (cardsResponse.success && cardsResponse.cards) {
          const convertedCards = cardsResponse.cards.map((card: any) => {
            categorySet.add(deck.title);
            
            return {
              id: card.id,
              question: card.front,
              answer: card.back,
              difficulty: card.difficulty || 'medium',
              category: deck.title,
              nextReview: card.next_review ? new Date(card.next_review) : new Date(Date.now() - 24 * 60 * 60 * 1000),
              interval: card.interval || 1,
              repetitions: card.reviews || 0,
              efactor: card.ease_factor || 2.5
            } as Flashcard;
          });
          
          allCards.push(...convertedCards);
        }
      }

      setFlashcards(allCards);
      
      const due = allCards.filter(card => card.nextReview <= new Date());
      setDueCards(due);

      setCategories(Array.from(categorySet));
      
      setIsLoading(false);
    } catch (error: any) {
      console.error('Error loading flashcards:', error);
      if (error.message.includes('404') || error.message.includes('non-JSON response')) {
        toast.error('⚠️ Backend not deployed. Please run: supabase functions deploy', {
          duration: 5000,
        });
      } else {
        toast.error('Failed to load flashcards');
      }
      setIsLoading(false);
    }
  };

  const startReviewSession = () => {
    if (dueCards.length === 0) {
      toast.error("No cards are due for review right now!");
      return;
    }

    setStudySession({
      totalCards: dueCards.length,
      currentCard: 0,
      correctAnswers: 0,
      startTime: new Date(),
      type: 'spaced'
    });
    setCurrentSessionCards(dueCards);
    setCurrentCardIndex(0);
    setShowAnswer(false);
    setCurrentView('session');
    toast.success(`Starting spaced review session with ${dueCards.length} cards`);
    
    // Track activity - study session started
    addActivity(
      'study_session_started',
      `Started spaced repetition`,
      `Reviewing ${dueCards.length} due cards`,
      {
        cardCount: dueCards.length
      }
    );
  };

  const startCategoryReview = (category: string) => {
    const categoryCards = flashcards.filter(card => card.category === category);
    
    if (categoryCards.length === 0) {
      toast.error(`No flashcards found in ${category} category!`);
      return;
    }

    const shuffledCards = [...categoryCards].sort(() => Math.random() - 0.5);

    setStudySession({
      totalCards: categoryCards.length,
      currentCard: 0,
      correctAnswers: 0,
      startTime: new Date(),
      type: 'category',
      category: category
    });
    setCurrentSessionCards(shuffledCards);
    setCurrentCardIndex(0);
    setShowAnswer(false);
    setCurrentView('session');
    toast.success(`Starting ${category} review with ${categoryCards.length} cards`);
  };

  const showCategorySelection = () => {
    setCurrentView('categories');
  };

  const startStudyAll = () => {
    if (flashcards.length === 0) {
      toast.error("No flashcards available to study!");
      return;
    }

    const shuffledCards = [...flashcards].sort(() => Math.random() - 0.5);

    setStudySession({
      totalCards: flashcards.length,
      currentCard: 0,
      correctAnswers: 0,
      startTime: new Date(),
      type: 'all'
    });
    setCurrentSessionCards(shuffledCards);
    setCurrentCardIndex(0);
    setShowAnswer(false);
    setCurrentView('session');
    toast.success(`Starting study session with all ${flashcards.length} cards`);
    
    // Track activity - study session started
    addActivity(
      'study_session_started',
      `Started studying all cards`,
      `Reviewing ${flashcards.length} cards`,
      {
        cardCount: flashcards.length
      }
    );
  };

  const calculateNextReview = (card: Flashcard, quality: number): Flashcard => {
    let newInterval = card.interval;
    let newRepetitions = card.repetitions;
    let newEfactor = card.efactor;

    if (quality >= 3) {
      if (newRepetitions === 0) {
        newInterval = 1;
      } else if (newRepetitions === 1) {
        newInterval = 6;
      } else {
        newInterval = Math.round(newInterval * newEfactor);
      }
      newRepetitions += 1;
    } else {
      newRepetitions = 0;
      newInterval = 1;
    }

    newEfactor = newEfactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
    if (newEfactor < 1.3) {
      newEfactor = 1.3;
    }

    return {
      ...card,
      interval: newInterval,
      repetitions: newRepetitions,
      efactor: newEfactor,
      nextReview: new Date(Date.now() + newInterval * 24 * 60 * 60 * 1000)
    };
  };

  const handleAnswer = (quality: number) => {
    if (!studySession) return;

    const currentCard = currentSessionCards[currentCardIndex];
    
    if (studySession.type === 'spaced') {
      const updatedCard = calculateNextReview(currentCard, quality);
      
      setFlashcards(prev => 
        prev.map(card => card.id === currentCard.id ? updatedCard : card)
      );
    }

    const isCorrect = quality >= 3;
    setStudySession(prev => prev ? {
      ...prev,
      correctAnswers: prev.correctAnswers + (isCorrect ? 1 : 0)
    } : null);

    if (currentCardIndex < currentSessionCards.length - 1) {
      setCurrentCardIndex(prev => prev + 1);
      setShowAnswer(false);
      const feedbackMessage = studySession.type === 'spaced' 
        ? (isCorrect ? "Correct! Moving to next card" : "Don't worry, you'll see this again soon")
        : (isCorrect ? "Great job! Next card" : "Keep practicing! Next card");
      toast.success(feedbackMessage);
    } else {
      finishSession();
    }
  };

  const finishSession = () => {
    if (!studySession) return;

    const timeSpent = Math.round((Date.now() - studySession.startTime.getTime()) / 1000 / 60);
    const accuracy = Math.round((studySession.correctAnswers / studySession.totalCards) * 100);
    
    setSessionResults({
      correct: studySession.correctAnswers,
      total: studySession.totalCards,
      timeSpent,
      cardsReviewed: currentSessionCards
    });

    if (studySession.type === 'spaced') {
      const newDueCards = flashcards.filter(card => card.nextReview <= new Date());
      setDueCards(newDueCards);
    }

    // Track activity - study session completed
    addActivity(
      'study_session_completed',
      `Completed study session`,
      `Studied ${studySession.totalCards} cards`,
      {
        cardCount: studySession.totalCards,
        accuracy,
        duration: timeSpent
      }
    );

    setCurrentView('results');
    toast.success("Review session completed!");
  };

  const resetSession = () => {
    setCurrentView('overview');
    setStudySession(null);
    setSessionResults(null);
    setCurrentSessionCards([]);
    setCurrentCardIndex(0);
    setShowAnswer(false);
  };

  const handleFlipCard = () => {
    setIsFlipping(true);
    setTimeout(() => {
      setShowAnswer(true);
      setIsFlipping(false);
    }, 300);
  };

  // Results Screen
  if (currentView === 'results' && sessionResults) {
    const accuracy = Math.round((sessionResults.correct / sessionResults.total) * 100);
    const passGrade = accuracy >= 70;

    return (
      <div className="flex-1 overflow-y-auto h-full p-4 md:p-8 bg-light-bg">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-8">
            <div className={`w-20 h-20 ${passGrade ? 'bg-green-100' : 'bg-blue-100'} rounded-full flex items-center justify-center mx-auto mb-4`}>
              <Trophy className={`w-10 h-10 ${passGrade ? 'text-green-600' : 'text-blue-600'}`} />
            </div>
            <h1 className="mb-2">Session Complete!</h1>
            <p className="text-light-secondary">Great job on completing your review session</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-8">
            <Card className="light-card text-center">
              <CardContent className="pt-6">
                <div className="mb-2" style={{ fontSize: '2rem', fontWeight: 'bold', color: '#22C55E' }}>
                  {sessionResults.correct}/{sessionResults.total}
                </div>
                <p className="text-light-secondary">Correct Answers</p>
              </CardContent>
            </Card>

            <Card className="light-card text-center">
              <CardContent className="pt-6">
                <div className="mb-2" style={{ fontSize: '2rem', fontWeight: 'bold', color: '#3B82F6' }}>
                  {accuracy}%
                </div>
                <p className="text-light-secondary">Accuracy</p>
              </CardContent>
            </Card>

            <Card className="light-card text-center">
              <CardContent className="pt-6">
                <div className="mb-2" style={{ fontSize: '2rem', fontWeight: 'bold', color: '#8B5CF6' }}>
                  {sessionResults.timeSpent}m
                </div>
                <p className="text-light-secondary">Time Spent</p>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-col sm:flex-row justify-center gap-4 flex-wrap">
            <Button onClick={resetSession} className="light-button-primary">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Overview
            </Button>
            {dueCards.length > 0 && (
              <Button onClick={startReviewSession} className="bg-green-600 hover:bg-green-700 text-white">
                <Clock className="w-4 h-4 mr-2" />
                Review More Cards
              </Button>
            )}
            <Button onClick={showCategorySelection} className="bg-purple-600 hover:bg-purple-700 text-white">
              <BookOpen className="w-4 h-4 mr-2" />
              Study by Category
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Study Session Screen
  if (currentView === 'session' && studySession) {
    const currentCard = currentSessionCards[currentCardIndex];
    const progress = ((currentCardIndex + 1) / studySession.totalCards) * 100;

    return (
      <div className="flex-1 overflow-auto p-4 md:p-8 bg-light-bg">
        <div className="max-w-4xl mx-auto">
          {/* Progress Header */}
          <div className="mb-8">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-4 gap-3">
              <div className="flex items-center space-x-4">
                <Button
                  onClick={resetSession}
                  variant="outline"
                  size="sm"
                  className="flex items-center gap-2"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Exit Session
                </Button>
                <span className="text-light-secondary">
                  Card {currentCardIndex + 1} of {studySession.totalCards}
                  {studySession.type === 'category' && (
                    <Badge className="ml-2 bg-purple-100 text-purple-700">
                      {studySession.category}
                    </Badge>
                  )}
                  {studySession.type === 'all' && (
                    <Badge className="ml-2 bg-indigo-100 text-indigo-700">
                      All Cards
                    </Badge>
                  )}
                  {studySession.type === 'spaced' && (
                    <Badge className="ml-2 bg-orange-100 text-orange-700">
                      Spaced Review
                    </Badge>
                  )}
                </span>
              </div>
              <div className="text-light-secondary">
                Correct: {studySession.correctAnswers}/{currentCardIndex + (showAnswer ? 1 : 0)}
              </div>
            </div>
            <Progress value={progress} className="h-2" />
          </div>

          {/* Flashcard */}
          <Card className={`light-card mb-6 min-h-[350px] flex flex-col justify-center transition-all duration-300 ${isFlipping ? 'scale-95 opacity-50' : 'scale-100 opacity-100'}`}>
            <CardContent className="p-8">
              <div className="text-center">
                <div className="mb-6">
                  <Badge className={`mb-4 ${showAnswer ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'}`}>
                    {showAnswer ? 'Answer' : 'Question'}
                  </Badge>
                  <div className="min-h-[120px] flex items-center justify-center">
                    <p className="text-light-primary" style={{ fontSize: '1.25rem', lineHeight: '1.75' }}>
                      {showAnswer ? currentCard.answer : currentCard.question}
                    </p>
                  </div>
                </div>

                {!showAnswer ? (
                  <Button
                    onClick={handleFlipCard}
                    className="light-button-primary px-8 py-6"
                    disabled={isFlipping}
                  >
                    <RotateCcw className={`w-5 h-5 mr-2 ${isFlipping ? 'animate-spin' : ''}`} />
                    Show Answer
                  </Button>
                ) : (
                  <div className="space-y-4">
                    <p className="text-light-secondary mb-4">
                      {studySession.type === 'spaced' 
                        ? "How well did you know this?" 
                        : "Did you get this correct?"
                      }
                    </p>
                    <div className="flex flex-wrap justify-center gap-3">
                      {studySession.type === 'spaced' ? (
                        <>
                          <Button
                            onClick={() => handleAnswer(1)}
                            className="bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 text-white px-6 py-3 flex items-center gap-2 shadow-lg transition-all duration-200"
                          >
                            <X className="w-4 h-4" />
                            Again
                          </Button>
                          <Button
                            onClick={() => handleAnswer(3)}
                            className="bg-gradient-to-r from-yellow-500 to-yellow-600 hover:from-yellow-600 hover:to-yellow-700 text-white px-6 py-3 flex items-center gap-2 shadow-lg transition-all duration-200"
                          >
                            <RotateCcw className="w-4 h-4" />
                            Hard
                          </Button>
                          <Button
                            onClick={() => handleAnswer(4)}
                            className="bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white px-6 py-3 flex items-center gap-2 shadow-lg transition-all duration-200"
                          >
                            <Target className="w-4 h-4" />
                            Good
                          </Button>
                          <Button
                            onClick={() => handleAnswer(5)}
                            className="bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white px-6 py-3 flex items-center gap-2 shadow-lg transition-all duration-200"
                          >
                            <CheckCircle className="w-4 h-4" />
                            Easy
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            onClick={() => handleAnswer(1)}
                            className="bg-red-500 hover:bg-red-600 text-white px-8 py-3 flex items-center gap-2 shadow-lg"
                          >
                            <X className="w-5 h-5" />
                            Incorrect
                          </Button>
                          <Button
                            onClick={() => handleAnswer(4)}
                            className="bg-green-500 hover:bg-green-600 text-white px-8 py-3 flex items-center gap-2 shadow-lg"
                          >
                            <CheckCircle className="w-5 h-5" />
                            Correct
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Category Badge */}
          <div className="text-center">
            <Badge variant="outline" className="text-light-secondary">
              Category: {currentCard.category}
            </Badge>
          </div>
        </div>
      </div>
    );
  }

  // Category Selection Screen
  if (currentView === 'categories') {
    return (
      <div className="flex-1 overflow-auto p-4 md:p-8 bg-light-bg">
        <div className="max-w-6xl mx-auto">
          <div className="mb-8">
            <div className="flex items-center gap-4 mb-4">
              <Button
                onClick={() => setCurrentView('overview')}
                variant="outline"
                size="sm"
                className="flex items-center gap-2"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Overview
              </Button>
            </div>
            <h1 className="mb-2">Study by Category</h1>
            <p className="text-light-secondary">Choose a category to focus your study session</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-8">
            {categories.map((category) => {
              const categoryCards = flashcards.filter(card => card.category === category);
              const dueInCategory = categoryCards.filter(card => card.nextReview <= new Date()).length;
              const learnedInCategory = categoryCards.filter(card => card.repetitions > 0).length;
              
              return (
                <Card 
                  key={category} 
                  className="light-card cursor-pointer transition-all duration-200 hover:scale-105"
                  onClick={() => startCategoryReview(category)}
                >
                  <CardContent className="p-6 text-center">
                    <div className="w-16 h-16 bg-gradient-to-br from-blue-400 to-purple-500 rounded-full flex items-center justify-center mx-auto mb-4">
                      <BookOpen className="w-8 h-8 text-white" />
                    </div>
                    <h3 className="mb-2">{category}</h3>
                    <p className="text-light-secondary mb-4">{categoryCards.length} total cards</p>
                    
                    <div className="flex justify-center gap-2 mb-6">
                      <Badge variant="secondary">
                        {dueInCategory} due
                      </Badge>
                      <Badge variant="outline">
                        {learnedInCategory} learned
                      </Badge>
                    </div>

                    <Button className="w-full bg-gradient-to-r from-blue-400 to-purple-500 hover:from-blue-500 hover:to-purple-600 text-white rounded-xl">
                      <Play className="w-4 h-4 mr-2" />
                      Study {category}
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Category Stats */}
          <Card className="light-card">
            <CardHeader>
              <CardTitle>Category Overview</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {categories.map((category) => {
                const categoryCards = flashcards.filter(card => card.category === category);
                const progress = categoryCards.length > 0 
                  ? (categoryCards.filter(card => card.repetitions > 0).length / categoryCards.length) * 100
                  : 0;
                
                return (
                  <div key={category} className="flex items-center justify-between p-3 bg-light-hover rounded-xl">
                    <div className="flex items-center gap-3">
                      <div className="w-3 h-3 bg-light-cta rounded-full"></div>
                      <span className="text-light-primary">{category}</span>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-light-secondary">
                        {categoryCards.length} cards
                      </div>
                      <div className="w-24">
                        <Progress value={progress} className="h-2" />
                      </div>
                      <div className="text-light-secondary w-12 text-right">
                        {Math.round(progress)}%
                      </div>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // Overview Screen
  return (
    <div className="flex-1 overflow-auto p-4 md:p-8 bg-light-bg">
      <div className="max-w-6xl mx-auto">
        <div className="text-center mb-12">
          <h1 className="mb-3">Choose Your Study Mode</h1>
          <p className="text-light-secondary" style={{ fontSize: '1.125rem' }}>
            Select how you'd like to study your flashcards today
          </p>
        </div>

        {/* Loading State */}
        {isLoading && (
          <div className="flex flex-col items-center justify-center py-16">
            <div className="w-16 h-16 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mb-4"></div>
            <p className="text-light-secondary">Loading your flashcards...</p>
          </div>
        )}

        {/* Empty State */}
        {!isLoading && flashcards.length === 0 && (
          <div className="text-center py-16">
            <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <BookOpen className="w-10 h-10 text-gray-400" />
            </div>
            <h2 className="mb-3">No Flashcards Yet</h2>
            <p className="text-light-secondary mb-8 max-w-md mx-auto">
              You haven't created any flashcards yet. Upload study materials in the Upload Studio to get started!
            </p>
            <Button 
              className="light-button-primary px-8 py-6"
              onClick={() => window.location.hash = '#upload'}
            >
              <Plus className="w-5 h-5 mr-2" />
              Go to Upload Studio
            </Button>
          </div>
        )}

        {/* Study Options */}
        {!isLoading && flashcards.length > 0 && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
              {/* Spaced Review Card */}
              <Card 
                className="light-card text-center cursor-pointer transition-all duration-200 hover:scale-105" 
                onClick={startReviewSession}
              >
                <CardContent className="p-8">
                  <div className="w-16 h-16 bg-gradient-to-br from-orange-400 to-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Clock className="w-8 h-8 text-white" />
                  </div>
                  <h3 className="mb-2">Spaced Review</h3>
                  <p className="text-light-secondary mb-6">Study cards that are due for review</p>
                  <Button 
                    className="w-full bg-gradient-to-r from-orange-400 to-red-500 hover:from-orange-500 hover:to-red-600 text-white rounded-xl"
                    disabled={dueCards.length === 0}
                  >
                    <Play className="w-4 h-4 mr-2" />
                    Start Review
                  </Button>
                  <p className="text-light-secondary mt-3">
                    {dueCards.length} cards due
                  </p>
                </CardContent>
              </Card>

              {/* Study by Category Card */}
              <Card 
                className="light-card text-center cursor-pointer transition-all duration-200 hover:scale-105" 
                onClick={showCategorySelection}
              >
                <CardContent className="p-8">
                  <div className="w-16 h-16 bg-gradient-to-br from-purple-400 to-blue-500 rounded-full flex items-center justify-center mx-auto mb-4">
                    <BookOpen className="w-8 h-8 text-white" />
                  </div>
                  <h3 className="mb-2">Study by Category</h3>
                  <p className="text-light-secondary mb-6">Focus on specific topics and subjects</p>
                  <Button 
                    className="w-full bg-gradient-to-r from-purple-400 to-blue-500 hover:from-purple-500 hover:to-blue-600 text-white rounded-xl"
                    disabled={categories.length === 0}
                  >
                    <BookOpen className="w-4 h-4 mr-2" />
                    Browse Categories
                  </Button>
                  <p className="text-light-secondary mt-3">
                    {categories.length} categories
                  </p>
                </CardContent>
              </Card>

              {/* Study All Card */}
              <Card 
                className="light-card text-center cursor-pointer transition-all duration-200 hover:scale-105" 
                onClick={startStudyAll}
              >
                <CardContent className="p-8">
                  <div className="w-16 h-16 bg-gradient-to-br from-green-400 to-teal-500 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Brain className="w-8 h-8 text-white" />
                  </div>
                  <h3 className="mb-2">Study All Cards</h3>
                  <p className="text-light-secondary mb-6">Practice with all your flashcards</p>
                  <Button 
                    className="w-full bg-gradient-to-r from-green-400 to-teal-500 hover:from-green-500 hover:to-teal-600 text-white rounded-xl"
                  >
                    <Play className="w-4 h-4 mr-2" />
                    Study All
                  </Button>
                  <p className="text-light-secondary mt-3">
                    {flashcards.length} total cards
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* Study Stats */}
            <Card className="light-card">
              <CardHeader>
                <CardTitle>Your Study Progress</CardTitle>
                <CardDescription>Track your learning journey</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                  <div className="text-center">
                    <div className="text-light-cta mb-1" style={{ fontSize: '2rem', fontWeight: 'bold' }}>
                      {flashcards.length}
                    </div>
                    <p className="text-light-secondary">Total Cards</p>
                  </div>
                  <div className="text-center">
                    <div className="text-orange-600 mb-1" style={{ fontSize: '2rem', fontWeight: 'bold' }}>
                      {dueCards.length}
                    </div>
                    <p className="text-light-secondary">Due Today</p>
                  </div>
                  <div className="text-center">
                    <div className="text-green-600 mb-1" style={{ fontSize: '2rem', fontWeight: 'bold' }}>
                      {flashcards.filter(c => c.repetitions > 0).length}
                    </div>
                    <p className="text-light-secondary">Learned</p>
                  </div>
                  <div className="text-center">
                    <div className="text-purple-600 mb-1" style={{ fontSize: '2rem', fontWeight: 'bold' }}>
                      {categories.length}
                    </div>
                    <p className="text-light-secondary">Categories</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}