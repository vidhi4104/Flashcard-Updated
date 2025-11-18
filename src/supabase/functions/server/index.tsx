import { Hono } from "npm:hono";
import { cors } from "npm:hono/cors";
import { logger } from "npm:hono/logger";
import { createClient } from "npm:@supabase/supabase-js@2";
import * as kv from "./kv_store.tsx";

const app = new Hono();

// In-memory file storage fallback (for when Supabase Storage has credential issues)
const fileCache = new Map<string, { blob: Blob; timestamp: number; metadata: any }>();
const FILE_CACHE_TTL = 3600000; // 1 hour in milliseconds

// Clean up old cached files periodically
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of fileCache.entries()) {
    if (now - value.timestamp > FILE_CACHE_TTL) {
      fileCache.delete(key);
      console.log(`Cleaned up cached file: ${key}`);
    }
  }
}, 300000); // Run every 5 minutes

// Create Supabase clients
const getSupabaseAdmin = () => {
  return createClient(
    Deno.env.get('SUPABASE_URL') || '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
  );
};

const getSupabaseClient = () => {
  return createClient(
    Deno.env.get('SUPABASE_URL') || '',
    Deno.env.get('SUPABASE_ANON_KEY') || '',
  );
};

// Enable logger
app.use('*', logger(console.log));

// Enable CORS for all routes and methods
app.use(
  "/*",
  cors({
    origin: "*",
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    exposeHeaders: ["Content-Length"],
    maxAge: 600,
  }),
);

// Middleware to verify authentication
const verifyAuth = async (c: any, next: any) => {
  const accessToken = c.req.header('Authorization')?.split(' ')[1];
  if (!accessToken) {
    return c.json({ error: 'Unauthorized - No token provided' }, 401);
  }

  const supabase = getSupabaseAdmin();
  const { data: { user }, error } = await supabase.auth.getUser(accessToken);
  
  if (error || !user) {
    console.log('Authorization error during auth verification:', error);
    return c.json({ error: 'Unauthorized - Invalid token' }, 401);
  }

  c.set('userId', user.id);
  c.set('userEmail', user.email);
  await next();
};

// Storage bucket name constant
const STORAGE_BUCKET_NAME = 'make-f646c9b9-flashmind-files';
let storageInitialized = false;

// Initialize storage bucket on startup
const initStorage = async () => {
  const supabase = getSupabaseAdmin();
  
  try {
    console.log('Initializing storage bucket...');
    const { data: buckets, error: listError } = await supabase.storage.listBuckets();
    
    if (listError) {
      console.log('Error listing buckets:', listError);
      // Continue anyway, bucket might still exist
    }
    
    const bucketExists = buckets?.some(bucket => bucket.name === STORAGE_BUCKET_NAME);
    
    if (!bucketExists) {
      console.log(`Creating storage bucket: ${STORAGE_BUCKET_NAME}`);
      const { error } = await supabase.storage.createBucket(STORAGE_BUCKET_NAME, {
        public: false,
        fileSizeLimit: 52428800, // 50MB
        allowedMimeTypes: [
          'application/pdf',
          'text/plain',
          'image/jpeg',
          'image/png',
          'image/jpg',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/msword'
        ],
      });
      
      if (error) {
        console.log('Error creating storage bucket:', error);
        console.log('Storage may not be fully functional');
      } else {
        console.log('Storage bucket created successfully');
        storageInitialized = true;
      }
    } else {
      console.log('Storage bucket already exists');
      storageInitialized = true;
    }
  } catch (error) {
    console.log('Error initializing storage:', error);
    console.log('Will attempt to use storage anyway');
  }
};

// Call initialization
initStorage();

// Health check endpoint
app.get("/make-server-f646c9b9/health", (c) => {
  return c.json({ status: "ok", message: "FlashMind backend is running" });
});

// ============= AUTH ENDPOINTS =============

// Sign up
app.post("/make-server-f646c9b9/auth/signup", async (c) => {
  try {
    const { email, password, name } = await c.req.json();
    
    if (!email || !password || !name) {
      return c.json({ error: 'Email, password, and name are required' }, 400);
    }

    const supabaseAdmin = getSupabaseAdmin();
    
    // Create user with admin API
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      user_metadata: { name },
      // Automatically confirm the user's email since an email server hasn't been configured
      email_confirm: true,
    });

    if (error) {
      console.log('Error during user signup:', error);
      
      // Provide user-friendly error messages
      let userMessage = error.message;
      
      if (error.message.includes('already been registered') || 
          error.message.includes('already exists') ||
          error.message.includes('duplicate')) {
        userMessage = 'This email is already registered. Please sign in instead.';
      } else if (error.message.includes('invalid email')) {
        userMessage = 'Please enter a valid email address.';
      } else if (error.message.includes('password')) {
        userMessage = 'Password must be at least 6 characters long.';
      }
      
      return c.json({ error: userMessage }, 400);
    }

    // Initialize user data in KV store
    const userId = data.user.id;
    await kv.set(`user:${userId}`, {
      id: userId,
      email,
      name,
      created_at: new Date().toISOString(),
      stats: {
        streak: 0,
        total_cards: 0,
        level: 1,
        total_decks: 0,
        cards_studied_today: 0,
      }
    });

    // Auto-login the user after signup
    const supabaseClient = getSupabaseClient();
    const { data: loginData, error: loginError } = await supabaseClient.auth.signInWithPassword({
      email,
      password,
    });

    if (loginError) {
      console.log('Error during auto-login after signup:', loginError);
      // Still return success, but user will need to login manually
      return c.json({ 
        success: true, 
        user: { 
          id: userId, 
          email, 
          name 
        },
        message: 'Account created. Please login.'
      });
    }

    return c.json({ 
      success: true,
      access_token: loginData.session.access_token,
      user: { 
        id: userId, 
        email, 
        name 
      } 
    });
  } catch (error) {
    console.log('Signup error:', error);
    return c.json({ error: 'Signup failed' }, 500);
  }
});

// Login
app.post("/make-server-f646c9b9/auth/login", async (c) => {
  try {
    const { email, password } = await c.req.json();
    
    if (!email || !password) {
      return c.json({ error: 'Email and password are required' }, 400);
    }

    const supabase = getSupabaseClient();
    
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      console.log('Error during user login:', error);
      return c.json({ error: error.message }, 400);
    }

    return c.json({ 
      success: true, 
      access_token: data.session.access_token,
      user: data.user 
    });
  } catch (error) {
    console.log('Login error:', error);
    return c.json({ error: 'Login failed' }, 500);
  }
});

// Get current user
app.get("/make-server-f646c9b9/auth/me", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const userData = await kv.get(`user:${userId}`);
    
    if (!userData) {
      return c.json({ error: 'User data not found' }, 404);
    }

    return c.json({ success: true, user: userData });
  } catch (error) {
    console.log('Error fetching user data:', error);
    return c.json({ error: 'Failed to fetch user data' }, 500);
  }
});

// ============= DECK ENDPOINTS =============

// Create deck
app.post("/make-server-f646c9b9/decks", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const { title, description, privacy = 'private' } = await c.req.json();
    
    if (!title) {
      return c.json({ error: 'Title is required' }, 400);
    }

    const deckId = crypto.randomUUID();
    const deck = {
      id: deckId,
      user_id: userId,
      title,
      description: description || '',
      privacy,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      card_count: 0,
    };

    await kv.set(`deck:${deckId}`, deck);
    await kv.set(`user_deck:${userId}:${deckId}`, deckId);

    // Update user stats
    const userData = await kv.get(`user:${userId}`);
    if (userData) {
      userData.stats.total_decks = (userData.stats.total_decks || 0) + 1;
      await kv.set(`user:${userId}`, userData);
    }

    return c.json({ success: true, deck });
  } catch (error) {
    console.log('Error creating deck:', error);
    return c.json({ error: 'Failed to create deck' }, 500);
  }
});

// Get user's decks
app.get("/make-server-f646c9b9/decks", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const userDecks = await kv.getByPrefix(`user_deck:${userId}:`);
    
    const decks = await Promise.all(
      userDecks.map(async (deckId) => {
        const deck = await kv.get(`deck:${deckId}`);
        return deck;
      })
    );

    return c.json({ success: true, decks: decks.filter(d => d !== null) });
  } catch (error) {
    console.log('Error fetching decks:', error);
    return c.json({ error: 'Failed to fetch decks' }, 500);
  }
});

// Get single deck
app.get("/make-server-f646c9b9/decks/:deckId", verifyAuth, async (c) => {
  try {
    const deckId = c.req.param('deckId');
    const deck = await kv.get(`deck:${deckId}`);
    
    if (!deck) {
      return c.json({ error: 'Deck not found' }, 404);
    }

    return c.json({ success: true, deck });
  } catch (error) {
    console.log('Error fetching deck:', error);
    return c.json({ error: 'Failed to fetch deck' }, 500);
  }
});

// Update deck
app.put("/make-server-f646c9b9/decks/:deckId", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const deckId = c.req.param('deckId');
    const updates = await c.req.json();
    
    const deck = await kv.get(`deck:${deckId}`);
    
    if (!deck) {
      return c.json({ error: 'Deck not found' }, 404);
    }

    if (deck.user_id !== userId) {
      return c.json({ error: 'Unauthorized to update this deck' }, 403);
    }

    const updatedDeck = {
      ...deck,
      ...updates,
      updated_at: new Date().toISOString(),
    };

    await kv.set(`deck:${deckId}`, updatedDeck);

    return c.json({ success: true, deck: updatedDeck });
  } catch (error) {
    console.log('Error updating deck:', error);
    return c.json({ error: 'Failed to update deck' }, 500);
  }
});

// Delete deck
app.delete("/make-server-f646c9b9/decks/:deckId", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const deckId = c.req.param('deckId');
    
    const deck = await kv.get(`deck:${deckId}`);
    
    if (!deck) {
      return c.json({ error: 'Deck not found' }, 404);
    }

    if (deck.user_id !== userId) {
      return c.json({ error: 'Unauthorized to delete this deck' }, 403);
    }

    // Delete all cards in the deck
    const cards = await kv.getByPrefix(`deck_card:${deckId}:`);
    for (const cardId of cards) {
      await kv.del(`card:${cardId}`);
      await kv.del(`deck_card:${deckId}:${cardId}`);
    }

    // Delete deck
    await kv.del(`deck:${deckId}`);
    await kv.del(`user_deck:${userId}:${deckId}`);

    // Update user stats
    const userData = await kv.get(`user:${userId}`);
    if (userData) {
      userData.stats.total_decks = Math.max(0, (userData.stats.total_decks || 1) - 1);
      userData.stats.total_cards = Math.max(0, (userData.stats.total_cards || cards.length) - cards.length);
      await kv.set(`user:${userId}`, userData);
    }

    return c.json({ success: true, message: 'Deck deleted successfully' });
  } catch (error) {
    console.log('Error deleting deck:', error);
    return c.json({ error: 'Failed to delete deck' }, 500);
  }
});

// ============= FLASHCARD ENDPOINTS =============

// Create flashcard
app.post("/make-server-f646c9b9/cards", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const { deck_id, front, back, difficulty = 'medium' } = await c.req.json();
    
    if (!deck_id || !front || !back) {
      return c.json({ error: 'Deck ID, front, and back are required' }, 400);
    }

    // Verify deck ownership
    const deck = await kv.get(`deck:${deck_id}`);
    if (!deck || deck.user_id !== userId) {
      return c.json({ error: 'Deck not found or unauthorized' }, 403);
    }

    const cardId = crypto.randomUUID();
    const card = {
      id: cardId,
      deck_id,
      front,
      back,
      difficulty,
      created_at: new Date().toISOString(),
      next_review: new Date().toISOString(),
      interval: 1,
      ease_factor: 2.5,
      reviews: 0,
    };

    await kv.set(`card:${cardId}`, card);
    await kv.set(`deck_card:${deck_id}:${cardId}`, cardId);

    // Update deck card count
    deck.card_count = (deck.card_count || 0) + 1;
    deck.updated_at = new Date().toISOString();
    await kv.set(`deck:${deck_id}`, deck);

    // Update user stats
    const userData = await kv.get(`user:${userId}`);
    if (userData) {
      userData.stats.total_cards = (userData.stats.total_cards || 0) + 1;
      await kv.set(`user:${userId}`, userData);
    }

    return c.json({ success: true, card });
  } catch (error) {
    console.log('Error creating card:', error);
    return c.json({ error: 'Failed to create card' }, 500);
  }
});

// Get cards in a deck
app.get("/make-server-f646c9b9/decks/:deckId/cards", verifyAuth, async (c) => {
  try {
    const deckId = c.req.param('deckId');
    const cardIds = await kv.getByPrefix(`deck_card:${deckId}:`);
    
    const cards = await Promise.all(
      cardIds.map(async (cardId) => {
        const card = await kv.get(`card:${cardId}`);
        return card;
      })
    );

    return c.json({ success: true, cards: cards.filter(c => c !== null) });
  } catch (error) {
    console.log('Error fetching cards:', error);
    return c.json({ error: 'Failed to fetch cards' }, 500);
  }
});

// Update card
app.put("/make-server-f646c9b9/cards/:cardId", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const cardId = c.req.param('cardId');
    const updates = await c.req.json();
    
    const card = await kv.get(`card:${cardId}`);
    
    if (!card) {
      return c.json({ error: 'Card not found' }, 404);
    }

    // Verify deck ownership
    const deck = await kv.get(`deck:${card.deck_id}`);
    if (!deck || deck.user_id !== userId) {
      return c.json({ error: 'Unauthorized to update this card' }, 403);
    }

    const updatedCard = {
      ...card,
      ...updates,
    };

    await kv.set(`card:${cardId}`, updatedCard);

    return c.json({ success: true, card: updatedCard });
  } catch (error) {
    console.log('Error updating card:', error);
    return c.json({ error: 'Failed to update card' }, 500);
  }
});

// Delete card
app.delete("/make-server-f646c9b9/cards/:cardId", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const cardId = c.req.param('cardId');
    
    const card = await kv.get(`card:${cardId}`);
    
    if (!card) {
      return c.json({ error: 'Card not found' }, 404);
    }

    // Verify deck ownership
    const deck = await kv.get(`deck:${card.deck_id}`);
    if (!deck || deck.user_id !== userId) {
      return c.json({ error: 'Unauthorized to delete this card' }, 403);
    }

    await kv.del(`card:${cardId}`);
    await kv.del(`deck_card:${card.deck_id}:${cardId}`);

    // Update deck card count
    deck.card_count = Math.max(0, (deck.card_count || 1) - 1);
    deck.updated_at = new Date().toISOString();
    await kv.set(`deck:${card.deck_id}`, deck);

    // Update user stats
    const userData = await kv.get(`user:${userId}`);
    if (userData) {
      userData.stats.total_cards = Math.max(0, (userData.stats.total_cards || 1) - 1);
      await kv.set(`user:${userId}`, userData);
    }

    return c.json({ success: true, message: 'Card deleted successfully' });
  } catch (error) {
    console.log('Error deleting card:', error);
    return c.json({ error: 'Failed to delete card' }, 500);
  }
});

// ============= DEBUG ENDPOINTS =============

// Get all user data for debugging
app.get("/make-server-f646c9b9/debug/user-data", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    console.log('=== DEBUG: Fetching all user data ===');
    
    // Get user data
    const userData = await kv.get(`user:${userId}`);
    
    // Get all decks
    const deckIds = await kv.getByPrefix(`user_deck:${userId}:`);
    const decks = await Promise.all(
      deckIds.map(async (deckId) => await kv.get(`deck:${deckId}`))
    );
    
    // Get all cards for each deck
    const decksWithCards = await Promise.all(
      decks.map(async (deck) => {
        if (!deck) return null;
        const cardIds = await kv.getByPrefix(`deck_card:${deck.id}:`);
        const cards = await Promise.all(
          cardIds.map(async (cardId) => await kv.get(`card:${cardId}`))
        );
        return {
          ...deck,
          cards: cards.filter(c => c !== null)
        };
      })
    );
    
    const result = {
      user: userData,
      decks: decksWithCards.filter(d => d !== null),
      totalDecks: decksWithCards.length,
      totalCards: decksWithCards.reduce((sum, d) => sum + (d?.cards?.length || 0), 0)
    };
    
    console.log(`User has ${result.totalDecks} decks and ${result.totalCards} cards`);
    
    return c.json({ success: true, data: result });
  } catch (error) {
    console.error('Debug error:', error);
    return c.json({ error: 'Failed to fetch debug data' }, 500);
  }
});

// Clear all user data (for debugging)
app.post("/make-server-f646c9b9/debug/clear-data", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    console.log(`=== DEBUG: Clearing all data for user ${userId} ===`);
    
    // Get all user's decks
    const deckIds = await kv.getByPrefix(`user_deck:${userId}:`);
    let deletedDecks = 0;
    let deletedCards = 0;
    
    // Delete each deck and its cards
    for (const deckId of deckIds) {
      // Get all cards in this deck
      const cardIds = await kv.getByPrefix(`deck_card:${deckId}:`);
      
      // Delete all cards
      for (const cardId of cardIds) {
        await kv.del(`card:${cardId}`);
        await kv.del(`deck_card:${deckId}:${cardId}`);
        deletedCards++;
      }
      
      // Delete the deck
      await kv.del(`deck:${deckId}`);
      await kv.del(`user_deck:${userId}:${deckId}`);
      deletedDecks++;
    }
    
    // Reset user stats
    const userData = await kv.get(`user:${userId}`);
    if (userData) {
      userData.stats.total_decks = 0;
      userData.stats.total_cards = 0;
      userData.stats.cards_studied = 0;
      await kv.set(`user:${userId}`, userData);
    }
    
    console.log(`Cleared ${deletedDecks} decks and ${deletedCards} cards`);
    
    return c.json({
      success: true,
      message: 'All user data cleared',
      deleted: { decks: deletedDecks, cards: deletedCards }
    });
  } catch (error) {
    console.error('Clear data error:', error);
    return c.json({ error: 'Failed to clear data' }, 500);
  }
});

// ============= STUDY SESSION ENDPOINTS =============

// Get due cards for study
app.get("/make-server-f646c9b9/study/due", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const deckId = c.req.query('deck_id');
    
    let allCards = [];
    
    if (deckId) {
      // Get cards from specific deck
      const cardIds = await kv.getByPrefix(`deck_card:${deckId}:`);
      allCards = await Promise.all(
        cardIds.map(async (cardId) => await kv.get(`card:${cardId}`))
      );
    } else {
      // Get all user's cards
      const userDecks = await kv.getByPrefix(`user_deck:${userId}:`);
      for (const deckId of userDecks) {
        const cardIds = await kv.getByPrefix(`deck_card:${deckId}:`);
        const deckCards = await Promise.all(
          cardIds.map(async (cardId) => await kv.get(`card:${cardId}`))
        );
        allCards.push(...deckCards);
      }
    }

    // Filter due cards
    const now = new Date();
    const dueCards = allCards.filter(card => {
      if (!card) return false;
      const nextReview = new Date(card.next_review);
      return nextReview <= now;
    });

    return c.json({ success: true, cards: dueCards, total: dueCards.length });
  } catch (error) {
    console.log('Error fetching due cards:', error);
    return c.json({ error: 'Failed to fetch due cards' }, 500);
  }
});

// Record study session
app.post("/make-server-f646c9b9/study/record", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const { card_id, quality } = await c.req.json();
    
    if (!card_id || quality === undefined) {
      return c.json({ error: 'Card ID and quality are required' }, 400);
    }

    const card = await kv.get(`card:${card_id}`);
    
    if (!card) {
      return c.json({ error: 'Card not found' }, 404);
    }

    // Verify deck ownership
    const deck = await kv.get(`deck:${card.deck_id}`);
    if (!deck || deck.user_id !== userId) {
      return c.json({ error: 'Unauthorized' }, 403);
    }

    // SM-2 Algorithm for spaced repetition
    const oldEaseFactor = card.ease_factor || 2.5;
    const oldInterval = card.interval || 1;
    
    let newEaseFactor = oldEaseFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
    if (newEaseFactor < 1.3) newEaseFactor = 1.3;
    
    let newInterval;
    if (quality < 3) {
      newInterval = 1;
    } else {
      if (oldInterval === 1) {
        newInterval = 6;
      } else {
        newInterval = Math.round(oldInterval * newEaseFactor);
      }
    }

    const nextReview = new Date();
    nextReview.setDate(nextReview.getDate() + newInterval);

    card.ease_factor = newEaseFactor;
    card.interval = newInterval;
    card.next_review = nextReview.toISOString();
    card.reviews = (card.reviews || 0) + 1;
    card.last_reviewed = new Date().toISOString();

    await kv.set(`card:${card_id}`, card);

    // Record study session
    const sessionId = crypto.randomUUID();
    const session = {
      id: sessionId,
      user_id: userId,
      card_id,
      quality,
      timestamp: new Date().toISOString(),
    };
    await kv.set(`session:${sessionId}`, session);
    await kv.set(`user_session:${userId}:${sessionId}`, sessionId);

    // Update user stats
    const userData = await kv.get(`user:${userId}`);
    if (userData) {
      userData.stats.cards_studied_today = (userData.stats.cards_studied_today || 0) + 1;
      
      // Update streak
      const today = new Date().toDateString();
      const lastStudy = userData.last_study_date || null;
      
      if (lastStudy !== today) {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        
        if (lastStudy === yesterday.toDateString()) {
          userData.stats.streak = (userData.stats.streak || 0) + 1;
        } else if (lastStudy !== today) {
          userData.stats.streak = 1;
        }
        
        userData.last_study_date = today;
        userData.stats.cards_studied_today = 1;
      }
      
      await kv.set(`user:${userId}`, userData);
    }

    return c.json({ success: true, card, next_interval: newInterval });
  } catch (error) {
    console.log('Error recording study session:', error);
    return c.json({ error: 'Failed to record study session' }, 500);
  }
});

// ============= COMMUNITY ENDPOINTS =============

// Get community decks
app.get("/make-server-f646c9b9/community/decks", async (c) => {
  try {
    console.log('=== Fetching community decks ===');
    const search = c.req.query('search') || '';
    
    // Try to get decks from database, but return empty array if it fails
    let allDecks = [];
    try {
      console.log('Getting all decks with prefix "deck:"...');
      allDecks = await kv.getByPrefix('deck:');
      console.log(`Found ${allDecks?.length || 0} total decks`);
    } catch (dbError) {
      console.warn('Database query failed, returning empty decks array:', dbError?.message);
      // Return empty array if database query fails
      return c.json({ success: true, decks: [] });
    }
    
    if (!allDecks || allDecks.length === 0) {
      console.log('No decks found in database');
      return c.json({ success: true, decks: [] });
    }
    
    const publicDecks = [];
    for (const deck of allDecks) {
      try {
        if (deck && deck.privacy === 'public') {
          console.log(`Processing public deck: ${deck.id} - ${deck.title}`);
          
          // Get community stats
          const stats = await kv.get(`community_stats:${deck.id}`) || {
            likes: 0,
            views: 0,
            downloads: 0,
          };
          
          // Get creator info
          let creator = null;
          if (deck.user_id) {
            creator = await kv.get(`user:${deck.user_id}`);
          }
          
          publicDecks.push({
            ...deck,
            stats,
            creator: creator ? { name: creator.name, id: creator.id, email: creator.email } : null,
          });
        }
      } catch (deckError) {
        console.log(`Error processing deck ${deck?.id}:`, deckError);
        // Continue processing other decks
      }
    }

    console.log(`Found ${publicDecks.length} public decks`);

    // Filter by search
    let filteredDecks = publicDecks;
    if (search) {
      filteredDecks = publicDecks.filter(deck => 
        (deck.title && deck.title.toLowerCase().includes(search.toLowerCase())) ||
        (deck.description && deck.description.toLowerCase().includes(search.toLowerCase()))
      );
    }

    // Sort by popularity
    filteredDecks.sort((a, b) => {
      const aPopularity = (a.stats?.likes || 0) + (a.stats?.downloads || 0);
      const bPopularity = (b.stats?.likes || 0) + (b.stats?.downloads || 0);
      return bPopularity - aPopularity;
    });

    console.log(`Returning ${filteredDecks.length} filtered public decks`);
    return c.json({ success: true, decks: filteredDecks });
  } catch (error) {
    console.error('Error fetching community decks:', error);
    console.error('Error stack:', error?.stack);
    // Return empty array instead of error to allow graceful fallback on frontend
    return c.json({ success: true, decks: [] });
  }
});

// Like a community deck
app.post("/make-server-f646c9b9/community/decks/:deckId/like", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const deckId = c.req.param('deckId');
    
    const likeKey = `like:${userId}:${deckId}`;
    const existingLike = await kv.get(likeKey);
    
    const stats = await kv.get(`community_stats:${deckId}`) || {
      likes: 0,
      views: 0,
      downloads: 0,
    };

    if (existingLike) {
      // Unlike
      await kv.del(likeKey);
      stats.likes = Math.max(0, stats.likes - 1);
    } else {
      // Like
      await kv.set(likeKey, true);
      stats.likes = (stats.likes || 0) + 1;
    }

    await kv.set(`community_stats:${deckId}`, stats);

    return c.json({ success: true, liked: !existingLike, stats });
  } catch (error) {
    console.log('Error liking deck:', error);
    return c.json({ error: 'Failed to like deck' }, 500);
  }
});

// Clone a community deck
app.post("/make-server-f646c9b9/community/decks/:deckId/clone", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const deckId = c.req.param('deckId');
    
    const originalDeck = await kv.get(`deck:${deckId}`);
    
    if (!originalDeck || originalDeck.privacy !== 'public') {
      return c.json({ error: 'Deck not found or not public' }, 404);
    }

    // Create new deck
    const newDeckId = crypto.randomUUID();
    const newDeck = {
      ...originalDeck,
      id: newDeckId,
      user_id: userId,
      title: `${originalDeck.title} (Copy)`,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      privacy: 'private',
    };

    await kv.set(`deck:${newDeckId}`, newDeck);
    await kv.set(`user_deck:${userId}:${newDeckId}`, newDeckId);

    // Clone cards
    const cardIds = await kv.getByPrefix(`deck_card:${deckId}:`);
    for (const cardId of cardIds) {
      const originalCard = await kv.get(`card:${cardId}`);
      if (originalCard) {
        const newCardId = crypto.randomUUID();
        const newCard = {
          ...originalCard,
          id: newCardId,
          deck_id: newDeckId,
          created_at: new Date().toISOString(),
          next_review: new Date().toISOString(),
          interval: 1,
          ease_factor: 2.5,
          reviews: 0,
        };
        
        await kv.set(`card:${newCardId}`, newCard);
        await kv.set(`deck_card:${newDeckId}:${newCardId}`, newCardId);
      }
    }

    // Update stats
    const stats = await kv.get(`community_stats:${deckId}`) || {
      likes: 0,
      views: 0,
      downloads: 0,
    };
    stats.downloads = (stats.downloads || 0) + 1;
    await kv.set(`community_stats:${deckId}`, stats);

    // Update user stats
    const userData = await kv.get(`user:${userId}`);
    if (userData) {
      userData.stats.total_decks = (userData.stats.total_decks || 0) + 1;
      userData.stats.total_cards = (userData.stats.total_cards || 0) + cardIds.length;
      await kv.set(`user:${userId}`, userData);
    }

    return c.json({ success: true, deck: newDeck });
  } catch (error) {
    console.log('Error cloning deck:', error);
    return c.json({ error: 'Failed to clone deck' }, 500);
  }
});

// ============= ANALYTICS ENDPOINTS =============

// Get user analytics
app.get("/make-server-f646c9b9/analytics", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    
    // Get user data
    const userData = await kv.get(`user:${userId}`);
    
    // Get study sessions
    const sessionIds = await kv.getByPrefix(`user_session:${userId}:`);
    const sessions = await Promise.all(
      sessionIds.map(async (sessionId) => await kv.get(`session:${sessionId}`))
    );

    // Calculate analytics
    const last7Days = new Date();
    last7Days.setDate(last7Days.getDate() - 7);
    
    const recentSessions = sessions.filter(s => 
      s && new Date(s.timestamp) >= last7Days
    );

    const dailyActivity = {};
    recentSessions.forEach(session => {
      const date = new Date(session.timestamp).toDateString();
      dailyActivity[date] = (dailyActivity[date] || 0) + 1;
    });

    // Get all cards for mastery calculation
    const userDecks = await kv.getByPrefix(`user_deck:${userId}:`);
    let allCards = [];
    for (const deckId of userDecks) {
      const cardIds = await kv.getByPrefix(`deck_card:${deckId}:`);
      const deckCards = await Promise.all(
        cardIds.map(async (cardId) => await kv.get(`card:${cardId}`))
      );
      allCards.push(...deckCards.filter(c => c !== null));
    }

    const masteryLevels = {
      beginner: allCards.filter(c => (c.reviews || 0) <= 2).length,
      intermediate: allCards.filter(c => (c.reviews || 0) > 2 && (c.reviews || 0) <= 5).length,
      advanced: allCards.filter(c => (c.reviews || 0) > 5).length,
    };

    return c.json({ 
      success: true, 
      analytics: {
        user_stats: userData?.stats || {},
        daily_activity: dailyActivity,
        total_sessions: sessions.length,
        recent_sessions: recentSessions.length,
        mastery_levels: masteryLevels,
        total_cards: allCards.length,
      }
    });
  } catch (error) {
    console.log('Error fetching analytics:', error);
    return c.json({ error: 'Failed to fetch analytics' }, 500);
  }
});

// ============= FILE UPLOAD ENDPOINTS =============

// Upload file
app.post("/make-server-f646c9b9/upload", verifyAuth, async (c) => {
  try {
    const userId = c.get('userId');
    const formData = await c.req.formData();
    const file = formData.get('file');
    
    if (!file) {
      return c.json({ error: 'No file provided' }, 400);
    }

    console.log(`Uploading file: ${file.name}, size: ${file.size}, type: ${file.type}`);

    const supabase = getSupabaseAdmin();
    const fileName = `${userId}/${Date.now()}-${file.name}`;

    // Try to upload to Supabase Storage with retry logic
    let uploadError;
    let data;
    let usedFallback = false;
    
    for (let attempt = 1; attempt <= 2; attempt++) {
      console.log(`Upload attempt ${attempt}...`);
      try {
        const uploadResult = await supabase.storage
          .from(STORAGE_BUCKET_NAME)
          .upload(fileName, file, {
            contentType: file.type,
            upsert: false,
          });
        
        data = uploadResult.data;
        uploadError = uploadResult.error;
        
        if (!uploadError) {
          console.log(`Upload successful on attempt ${attempt}`);
          break;
        }
        
        console.log(`Upload attempt ${attempt} failed:`, uploadError);
        
        // Wait before retry
        if (attempt < 2) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      } catch (err) {
        console.log(`Upload attempt ${attempt} threw error:`, err);
        uploadError = err;
        
        if (attempt < 2) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }
    }

    // If storage upload failed, use in-memory cache as fallback
    if (uploadError) {
      console.log('Storage upload failed, using in-memory cache fallback');
      
      try {
        // Store file in memory cache
        fileCache.set(fileName, {
          blob: file,
          timestamp: Date.now(),
          metadata: {
            name: file.name,
            type: file.type,
            size: file.size,
          }
        });
        
        usedFallback = true;
        console.log(`File cached in memory: ${fileName}`);
      } catch (cacheError) {
        console.log('Cache fallback also failed:', cacheError);
        const errorMsg = uploadError?.message || 'Failed to upload file';
        return c.json({ 
          error: errorMsg,
          details: 'Storage is temporarily unavailable. Please try again later.'
        }, 500);
      }
    }

    console.log(`File ${usedFallback ? 'cached' : 'uploaded'} successfully: ${fileName}`);

    // Create signed URL (only if not using fallback)
    let signedUrl = null;
    if (!usedFallback) {
      const { data: signedUrlData, error: urlError } = await supabase.storage
        .from(STORAGE_BUCKET_NAME)
        .createSignedUrl(fileName, 3600); // 1 hour expiry

      if (urlError) {
        console.log('Error creating signed URL:', urlError);
      } else {
        signedUrl = signedUrlData?.signedUrl;
      }
    }

    return c.json({ 
      success: true, 
      file: {
        name: file.name,
        path: fileName,
        url: signedUrl,
        type: file.type,
        usedFallback,
      }
    });
  } catch (error) {
    console.log('Error handling file upload:', error);
    return c.json({ 
      error: error?.message || 'Failed to upload file',
      details: 'An unexpected error occurred during upload'
    }, 500);
  }
});

// Process file and extract content
async function processFileContent(filePath: string, fileType: string, fileName: string, supabase: any): Promise<string> {
  console.log(`Processing file: ${fileName}, type: ${fileType}, path: ${filePath}`);
  
  try {
    let data;
    let downloadError;
    
    // First, check if file is in memory cache
    const cachedFile = fileCache.get(filePath);
    if (cachedFile) {
      console.log('File found in memory cache');
      data = cachedFile.blob;
      downloadError = null;
    } else {
      // Try to download file from storage with better error handling
      console.log('Downloading file from storage...');
      
      // First, try the download method
      try {
        const downloadResult = await supabase.storage
          .from(STORAGE_BUCKET_NAME)
          .download(filePath);
        
        data = downloadResult.data;
        downloadError = downloadResult.error;
      } catch (err) {
        console.log('Download method failed, trying alternative approach:', err);
        
        // Alternative: Use signed URL to fetch the file
        try {
          const { data: signedUrlData, error: urlError } = await supabase.storage
            .from(STORAGE_BUCKET_NAME)
            .createSignedUrl(filePath, 3600);
          
          if (urlError || !signedUrlData?.signedUrl) {
            throw new Error('Failed to create signed URL');
          }
          
          console.log('Fetching file via signed URL...');
          const response = await fetch(signedUrlData.signedUrl);
          if (!response.ok) {
            throw new Error(`Failed to fetch file: ${response.statusText}`);
          }
          
          data = await response.blob();
          downloadError = null;
        } catch (urlErr) {
          console.log('Signed URL approach also failed:', urlErr);
          downloadError = urlErr;
        }
      }
    }

    if (downloadError || !data) {
      console.log('Error downloading file from storage:', downloadError);
      throw new Error(`Failed to download file: ${downloadError?.message || 'Unknown error'}`);
    }

    console.log(`File ${cachedFile ? 'retrieved from cache' : 'downloaded'} successfully, size: ${data.size} bytes`);

    // Convert blob to text based on file type
    let content = '';
    
    if (fileType === 'text/plain') {
      console.log('Processing as text file...');
      content = await data.text();
      console.log(`Extracted ${content.length} characters from text file`);
    } else if (fileType === 'application/pdf') {
      console.log('Processing as PDF file...');
      // For PDF files, try to extract text
      const arrayBuffer = await data.arrayBuffer();
      console.log(`PDF ArrayBuffer size: ${arrayBuffer.byteLength} bytes`);
      
      // Try using pdfjs-dist which works better in Deno
      try {
        console.log('Attempting to load PDF with pdfjs-dist...');
        // Import pdfjs for better PDF parsing
        const pdfjsLib = await import('npm:pdfjs-dist@3.11.174');
        console.log('pdfjs-dist loaded successfully');
        
        // Load the PDF
        const uint8Array = new Uint8Array(arrayBuffer);
        console.log('Created Uint8Array of size:', uint8Array.length);
        const loadingTask = pdfjsLib.getDocument({ data: uint8Array });
        const pdf = await loadingTask.promise;
        
        console.log(`PDF loaded successfully, ${pdf.numPages} pages`);
        
        // Extract text from all pages with better formatting
        const pageTexts: string[] = [];
        const maxPages = Math.min(pdf.numPages, 50);
        console.log(`Extracting text from ${maxPages} pages...`);
        
        for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
          try {
            const page = await pdf.getPage(pageNum);
            const textContent = await page.getTextContent();
            console.log(`Page ${pageNum}: Found ${textContent.items.length} text items`);
            
            // Build text by joining all items with spaces
            let pageText = '';
            const items = textContent.items as any[];
            
            items.forEach((item: any, index: number) => {
              const text = item.str || '';
              if (text.trim()) {
                // Add the text
                pageText += text;
                
                // Check if next item is on a different line
                const nextItem = items[index + 1];
                if (nextItem) {
                  const yDiff = Math.abs(item.transform[5] - nextItem.transform[5]);
                  const xDiff = nextItem.transform[4] - item.transform[4];
                  
                  // If Y position changed significantly, add newline
                  if (yDiff > 2) {
                    pageText += '\n';
                  } 
                  // If same line but gap between items, add space
                  else if (xDiff > item.width || !text.endsWith(' ')) {
                    pageText += ' ';
                  }
                }
              }
            });
            
            const cleanedPageText = pageText.trim();
            if (cleanedPageText.length > 0) {
              pageTexts.push(cleanedPageText);
              console.log(`✓ Page ${pageNum}: Extracted ${cleanedPageText.length} characters`);
              console.log(`  Sample: ${cleanedPageText.substring(0, 100)}...`);
            } else {
              console.log(`✗ Page ${pageNum}: No text extracted`);
            }
          } catch (pageError) {
            console.log(`Error extracting page ${pageNum}:`, pageError);
          }
        }
        
        content = pageTexts.join('\n\n');
        console.log(`✓ TOTAL EXTRACTED: ${content.length} characters from ${pageTexts.length} pages`);
        
        // Clean up the content
        content = content
          .replace(/\s+/g, ' ') // Normalize whitespace
          .replace(/\n\s+/g, '\n') // Remove whitespace at line starts
          .replace(/\n{3,}/g, '\n\n'); // Normalize multiple line breaks
        
        if (content.length < 100) {
          // If very little content extracted, throw error instead of generating bad flashcards
          console.log('⚠️ CRITICAL: Very little content extracted from PDF');
          console.log('Cannot generate quality flashcards from insufficient content');
          
          throw new Error(`Unable to extract readable text from this PDF. The file may contain scanned images without OCR, be password-protected, or have formatting issues. Please:\n\n• Use a text-based PDF (not scanned images)\n• Remove any password protection\n• Try converting the PDF to a searchable format\n• Use OCR software if the PDF contains images\n\nFile: ${fileName} (${pdf.numPages} pages, ${Math.floor(arrayBuffer.byteLength / 1024)}KB)`);
        } else {
          console.log('✓ Successfully extracted meaningful content from PDF');
        }
      } catch (pdfError) {
        console.log('PDF parsing error:', pdfError);
        
        // If it's our custom error, re-throw it
        if (pdfError instanceof Error && pdfError.message.includes('Unable to extract readable text')) {
          throw pdfError;
        }
        
        // For other PDF errors, provide specific guidance
        const errorMsg = pdfError instanceof Error ? pdfError.message : 'Unknown error';
        const sizeKB = Math.floor(arrayBuffer.byteLength / 1024);
        
        let specificError = 'The PDF format may be incompatible or corrupted.';
        if (errorMsg.toLowerCase().includes('password')) {
          specificError = 'The PDF is password-protected.';
        } else if (errorMsg.toLowerCase().includes('encrypt')) {
          specificError = 'The PDF is encrypted.';
        } else if (errorMsg.toLowerCase().includes('invalid')) {
          specificError = 'The PDF format is invalid or corrupted.';
        }
        
        throw new Error(`Cannot process this PDF file: ${specificError}\n\nError: ${errorMsg}\n\nPlease ensure:\n• The PDF is not password-protected or encrypted\n• The file is not corrupted\n• The PDF contains searchable text\n\nFile: ${fileName} (${sizeKB}KB)

The flashcards will be generated based on the filename and general educational concepts related to: ${fileName.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ')}`;
      }
    } else if (fileType.startsWith('image/')) {
      console.log('Processing as image file...');
      const sizeKB = Math.floor(data.size / 1024);
      content = `Image File: ${fileName}\n\nThis is a ${sizeKB}KB image file. In a production environment, OCR (Optical Character Recognition) would be used to extract any text visible in the image.\n\nTypical content that could be extracted:\n- Handwritten notes\n- Printed text from slides or documents\n- Diagrams with labels\n- Charts and graphs with annotations\n\nFlashcards will be generated based on the file name and common study patterns.`;
    } else if (fileType.includes('word') || fileType.includes('document')) {
      console.log('Processing as Word document...');
      const sizeKB = Math.floor(data.size / 1024);
      content = `Word Document: ${fileName}\n\nThis is a ${sizeKB}KB Word document. In a production environment, document parsing libraries (like mammoth.js) would extract:\n- All paragraph text\n- Headings and subheadings\n- Lists and bullet points\n- Table contents\n- Comments and annotations\n\nFlashcards will be generated based on the file name and document structure.`;
    } else {
      console.log('Unsupported file type');
      content = `File: ${fileName}\n\nThis file type (${fileType}) requires specialized processing. Flashcards will be generated based on the file name.`;
    }

    console.log(`Final content length: ${content.length} characters`);
    return content;
  } catch (error) {
    console.log('Error processing file content:', error);
    // Return a fallback content instead of throwing
    return `File: ${fileName}\n\nUnable to process file content automatically. Error: ${error instanceof Error ? error.message : 'Unknown error'}\n\nFlashcards will be generated with general study questions.`;
  }
}

// AI-Powered flashcard generation using OpenAI
async function generateFlashcardsWithAI(content: string, fileName: string): Promise<Array<{ front: string; back: string }>> {
  console.log('=== AI FLASHCARD GENERATION ===');
  console.log('Content length:', content.length);
  console.log('File name:', fileName);
  
  const normalizedContent = content.replace(/\s+/g, ' ').trim();
  
  // If content is too short, return fallback
  if (normalizedContent.length < 50) {
    console.log('⚠️ WARNING: Content too short for flashcard generation!');
    return [
      { 
        front: `⚠️ Limited Content: What could be extracted from ${fileName}?`, 
        back: normalizedContent || `Unable to extract sufficient text from file: ${fileName}. The file may be scanned images (needs OCR), password-protected, or in an unsupported format.`
      }
    ];
  }

  try {
    // Validate content before attempting AI generation
    if (!normalizedContent || normalizedContent.trim().length < 50) {
      console.log('⚠️ Content too short for AI generation');
      throw new Error('Insufficient content for flashcard generation');
    }
    
    // Check if content looks like error messages
    const errorKeywords = ['password-protected', 'encrypted', 'corrupted', 'error occurred', 'cannot process', 'extraction failed'];
    const hasErrorKeywords = errorKeywords.some(keyword => normalizedContent.toLowerCase().includes(keyword));
    
    if (hasErrorKeywords) {
      console.log('⚠️ Content appears to contain error messages, not educational content');
      throw new Error('Content extraction failed - cannot generate flashcards from error messages');
    }

    // Advanced content preprocessing to extract only meaningful content
    console.log('=== CONTENT PREPROCESSING ===');
    console.log('Original content length:', normalizedContent.length);
    
    // Split into lines for analysis
    const lines = normalizedContent.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    console.log('Total lines:', lines.length);
    
    // Filter out structural elements and keep only content-rich lines
    const contentLines = lines.filter(line => {
      // Skip very short lines (likely headings/numbers)
      if (line.length < 20) return false;
      
      // Skip lines that are just numbers or unit markers
      if (/^(UNIT|CHAPTER|SECTION|MODULE)[-\s]*\d+$/i.test(line)) return false;
      if (/^\d+\.?\s*$/.test(line)) return false;
      
      // Skip lines with too many capital letters (likely headings)
      const upperCaseRatio = (line.match(/[A-Z]/g) || []).length / line.length;
      if (upperCaseRatio > 0.7 && line.length < 50) return false;
      
      // Skip page numbers and references
      if (/^(Page|P\.)\s*\d+/i.test(line)) return false;
      
      // Keep lines that look like sentences (have periods, commas, or are explanatory)
      const hasSentenceStructure = /[.,:;]/.test(line) || line.split(' ').length > 8;
      return hasSentenceStructure;
    });
    
    console.log('Content lines after filtering:', contentLines.length);
    console.log('Filtered out:', lines.length - contentLines.length, 'structural lines');
    
    // Join content lines back together
    let cleanedContent = contentLines.join(' ');
    
    // Clean up whitespace and formatting
    cleanedContent = cleanedContent
      // Remove common document headers/footers
      .replace(/Page \d+ of \d+/gi, '')
      .replace(/\d+\/\d+/g, '')
      // Remove excessive whitespace
      .replace(/\s+/g, ' ')
      // Remove standalone markers that slipped through
      .replace(/UNIT[-\s]*\d+/gi, '')
      .replace(/CHAPTER[-\s]*\d+/gi, '')
      .replace(/SECTION[-\s]*\d+/gi, '')
      .replace(/MODULE[-\s]*\d+/gi, '')
      .trim();

    console.log('Final cleaned content length:', cleanedContent.length);
    console.log('Cleaned content preview (first 800 chars):', cleanedContent.substring(0, 800));
    console.log('Cleaned content preview (last 300 chars):', cleanedContent.substring(Math.max(0, cleanedContent.length - 300)));

    // ===== CRITICAL VALIDATION BEFORE AI =====
    // Check if cleaned content is sufficient for educational flashcards
    if (cleanedContent.length < 200) {
      console.error('❌ VALIDATION FAILED: Cleaned content too short:', cleanedContent.length, 'chars');
      throw new Error('Insufficient educational content after filtering. The PDF may contain mostly headings, page numbers, or structural elements with no explanatory text.');
    }
    
    // Check if content still contains error indicators, recommendations, or meta-instructions
    const errorIndicators = [
      'password-protected',
      'encrypted',
      'corrupted',
      'incompatible with the parser',
      'error occurred',
      'cannot process',
      'extraction failed',
      'unable to extract',
      'file might be',
      'ensure the pdf',
      'try converting',
      'check if the pdf',
      'recommendation:',
      'recommendations:',
      'please ensure',
      'make sure',
      'readable text',
      'not just images',
      'different pdf format',
      'contains readable',
      'you should',
      'you must',
      'it is recommended',
      'common causes',
      'error details:',
      'processing error',
      'text extraction',
      'encountered a',
      'might be corrupted',
      'may be password',
      'pdfjs-lib',
      'getdocument',
      'not a function',
      'during text extraction',
      'pdf file encountered',
      'basics java.pdf'
    ];
    
    const contentLowercase = cleanedContent.toLowerCase();
    const foundErrorIndicators = errorIndicators.filter(indicator => 
      contentLowercase.includes(indicator)
    );
    
    if (foundErrorIndicators.length > 0) {
      console.error('❌ VALIDATION FAILED: Content contains error/recommendation indicators:', foundErrorIndicators);
      throw new Error(`The PDF extraction failed or contains error messages. Please ensure you upload a valid PDF with readable educational content (text paragraphs, definitions, explanations). The file may be corrupted, password-protected, or contain only images.`);
    }
    
    // Check for educational content markers
    const educationalMarkers = [
      /\b(is|are|was|were)\b.*\b(a|an|the)\b/i,  // Definitions
      /\b(define|definition|means|refers to|known as)\b/i,  // Explicit definitions
      /\b(because|therefore|thus|hence|consequently)\b/i,  // Explanations
      /\b(example|instance|such as|including|like)\b/i,  // Examples
      /\b(process|method|procedure|steps|approach)\b/i,  // Processes
    ];
    
    const hasEducationalContent = educationalMarkers.some(marker => 
      marker.test(cleanedContent)
    );
    
    if (!hasEducationalContent) {
      console.error('❌ VALIDATION FAILED: No educational content markers found');
      console.log('Content sample:', cleanedContent.substring(0, 500));
      throw new Error('The PDF appears to contain only structural elements (headings, titles, table of contents) without explanatory text. Please upload pages with actual educational content, definitions, or explanations.');
    }
    
    console.log('✅ VALIDATION PASSED: Content has', cleanedContent.length, 'chars and contains educational markers');

    // Truncate content if too long (OpenAI has token limits)
    const maxContentLength = 12000; // ~3000 tokens
    const contentToSend = cleanedContent.length > maxContentLength 
      ? cleanedContent.substring(0, maxContentLength) + '...[content truncated]'
      : cleanedContent;

    console.log('Sending request to OpenAI API...');
    console.log('Content length being sent:', contentToSend.length);

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${Deno.env.get('OPENAI_API_KEY') || ''}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini', // Better quality for educational content
        temperature: 0.7, // Balance between creativity and consistency
        messages: [
          {
            role: 'system',
            content: `You are an expert educational flashcard creator specializing in detailed, concept-focused question-answer pairs.

🎯 YOUR MISSION:
Create HIGH-QUALITY flashcards where:
- FRONT: One detailed, specific question about a meaningful concept
- BACK: A concise but clear answer that explains the concept fully

📋 STRICT REQUIREMENTS:

1. DETAILED QUESTIONS (Front of card):
   • Must be specific and focused on ONE key concept
   • Use complete, well-formed questions
   • Include context when needed (e.g., "In the context of machine learning, what is...")
   • Use question formats: "What is...", "How does...", "Why is...", "Explain the difference between...", "Describe the process of..."
   • Target meaningful concepts, NOT formatting, headings, or document structure

2. CONCISE BUT CLEAR ANSWERS (Back of card):
   • Provide complete explanations in 2-4 sentences
   • Include essential details, not just one-word answers
   • Add examples or context when relevant
   • Make it educational - students should LEARN from the answer
   • Avoid fluff - every sentence should add value

3. FOCUS ON MEANINGFUL CONCEPTS:
   ✅ INCLUDE: Definitions, processes, mechanisms, key principles, important facts, cause-effect relationships, comparisons, applications
   ❌ EXCLUDE: Document headings, unit numbers, chapter titles, page references, formatting elements, table of contents
   
⚠️ CRITICAL - NEVER CREATE FLASHCARDS ABOUT:
   ❌ Error messages or recommendations
   ❌ Instructions about PDFs or file formats
   ❌ Meta-content (content ABOUT the document)
   ❌ Anything that starts with "Ensure", "Try", "Check if", "Make sure"
   ❌ Technical instructions or troubleshooting steps
   
   ONLY create flashcards about the ACTUAL EDUCATIONAL SUBJECT MATTER being taught!

📚 PERFECT EXAMPLES:

✅ EXCELLENT (Detailed Q, Clear A):
Front: "What is the primary difference between supervised and unsupervised learning in machine learning?"
Back: "Supervised learning uses labeled training data where the correct output is known, allowing the model to learn the mapping between inputs and outputs. Unsupervised learning works with unlabeled data and finds patterns or structures on its own, such as clustering similar items together. Supervised learning requires more human effort but typically produces more accurate predictions for specific tasks."

✅ EXCELLENT (Specific concept):
Front: "How does the gradient descent algorithm optimize neural network weights?"
Back: "Gradient descent iteratively adjusts network weights by calculating the gradient (slope) of the loss function with respect to each weight. It moves the weights in the opposite direction of the gradient to minimize the error. The learning rate parameter controls the size of these steps, balancing speed of convergence with stability."

✅ EXCELLENT (Process-focused):
Front: "Explain the three main stages of the compiler compilation process."
Back: "The three stages are: (1) Lexical analysis - breaks source code into tokens, (2) Syntax analysis - checks if tokens follow grammar rules and creates a parse tree, and (3) Code generation - converts the parse tree into executable machine code. Each stage builds upon the previous one to transform high-level code into runnable programs."

❌ BAD (About structure):
Front: "What is Unit 1 about?"
Back: "Machine Learning"

❌ BAD (Vague question):
Front: "What is important in NLP?"
Back: "Tokenization and parsing"

❌ BAD (Too brief answer):
Front: "What is photosynthesis?"
Back: "Plants make food from sunlight."

❌ ABSOLUTELY TERRIBLE (Error/Recommendation):
Front: "Recommendations:"
Back: "Ensure the PDF is not password-protected - Try converting to a different PDF format - Check if the PDF contains readable text"

❌ ABSOLUTELY TERRIBLE (Meta-content):
Front: "What should you check before uploading?"
Back: "Make sure the file is not encrypted and contains readable text instead of just images."

These are NOT educational content - they are instructions about files!

🎓 QUALITY STANDARDS:
• Create 8-12 flashcards (adjust based on content richness)
• Cover the MOST IMPORTANT concepts comprehensively
• Each card must stand alone (understandable without other cards)
• Prioritize: Core definitions → Key mechanisms → Important distinctions → Practical applications
• Questions should be exam-worthy (things a student MUST know)
• Answers should be study guide quality (everything needed to understand the concept)

OUTPUT FORMAT:
Return ONLY a valid JSON array. No markdown, no code blocks, no explanations - just the raw JSON array.`
          },
          {
            role: 'user',
            content: `Analyze this educational content and create detailed question-answer flashcards:

${contentToSend}

📝 REQUIREMENTS FOR EACH FLASHCARD:

FRONT (Question):
• Write ONE detailed, specific question about a key concept FROM THE EDUCATIONAL CONTENT
• Make it clear and unambiguous
• Focus on meaningful concepts, NOT headings, formatting, errors, or recommendations
• Example: "What are the three main types of neural network architectures and their primary uses?"

BACK (Answer):  
• Provide a concise but clear answer (2-4 sentences) BASED ON THE EDUCATIONAL CONTENT
• Explain the concept fully with essential details
• Include examples or context when relevant
• Example: "The three main types are: (1) Feedforward networks for classification tasks, (2) Convolutional networks (CNNs) for image processing, and (3) Recurrent networks (RNNs) for sequential data like text or time series. Each architecture is optimized for different data structures and learning tasks."

🎯 FOCUS ON ACTUAL SUBJECT MATTER:
Extract the most important CONCEPTS, DEFINITIONS, PROCESSES, and KEY FACTS that students need to master about the SUBJECT BEING TAUGHT.

⛔ DO NOT CREATE FLASHCARDS ABOUT:
- Document structure, headings, formatting
- Error messages, recommendations, or instructions
- Anything about "PDFs", "files", "uploading", "checking", "ensuring"
- Meta-content (content about the document itself)

If the content contains error messages or recommendations instead of educational material, return an empty array: []

Return a valid JSON array of 8-12 high-quality flashcards:
[
  {"front": "Detailed question about concept", "back": "Concise but clear explanation"},
  ...
]`
          }
        ],
        temperature: 0.8,
        max_tokens: 3000
      })
    });

    if (!response.ok) {
      console.error('OpenAI API error:', response.status, response.statusText);
      throw new Error(`OpenAI API error: ${response.status}`);
    }

    const data = await response.json();
    console.log('OpenAI response received');

    if (!data.choices || !data.choices[0] || !data.choices[0].message) {
      console.error('Invalid OpenAI response structure:', JSON.stringify(data));
      throw new Error('Invalid OpenAI response');
    }

    const messageContent = data.choices[0].message.content;
    console.log('Raw AI response:', messageContent.substring(0, 200));

    // Parse the JSON response
    let flashcards: Array<{ front: string; back: string }> = [];
    
    try {
      // Try to extract JSON from the response (in case AI added markdown formatting)
      const jsonMatch = messageContent.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        flashcards = JSON.parse(jsonMatch[0]);
      } else {
        flashcards = JSON.parse(messageContent);
      }
    } catch (parseError) {
      console.error('Failed to parse AI response as JSON:', parseError);
      console.error('Response was:', messageContent);
      throw new Error('Failed to parse AI response');
    }

    // Validate flashcards quality - STRICT criteria for detailed Q&A
    console.log('=== VALIDATING FLASHCARD QUALITY (DETAILED Q&A) ===');
    console.log('Total flashcards from AI:', flashcards.length);
    
    const validFlashcards = flashcards.filter(card => {
      // Basic validation
      if (!card.front || !card.back) {
        console.log('❌ REJECTED: Missing front or back');
        return false;
      }
      
      const question = card.front.trim();
      const answer = card.back.trim();
      
      // STRICT: Questions must be detailed (at least 25 characters)
      if (question.length < 25) {
        console.log('❌ REJECTED short question:', question);
        return false;
      }
      
      // STRICT: Answers must be concise but clear (20-500 words)
      const answerWordCount = answer.split(/\s+/).length;
      if (answerWordCount < 20) {
        console.log('❌ REJECTED too brief answer (', answerWordCount, 'words):', question);
        return false;
      }
      
      if (answerWordCount > 500) {
        console.log('❌ REJECTED too long answer (', answerWordCount, 'words):', question);
        return false;
      }
      
      const questionLower = question.toLowerCase();
      const answerLower = answer.toLowerCase();
      
      // CRITICAL: Reject malformed questions
      if (questionLower.includes('what is -') || questionLower.includes('what are -')) {
        console.log('❌ REJECTED malformed question format:', question);
        return false;
      }
      
      // CRITICAL: Reject meta-content, errors, recommendations, instructions
      const metaContentKeywords = [
        'recommendation', 'ensure the pdf', 'try converting', 'check if', 
        'upload', 'password-protected', 'error', 'cannot', 'unable to',
        'make sure', 'please', 'you should', 'format -', 'readable text',
        'not just images', 'processing', 'extraction', 'file is', 'document is',
        'common causes', 'might be', 'may be', 'corrupted', 'encrypted',
        'error details:', 'encountered', 'processing error', 'text extraction',
        'pdf document:', '.pdf', '.java', 'pdfjs', 'getdocument', 'function',
        'file encountered', 'during text', 'not a function', 'file might'
      ];
      
      const containsMetaContent = metaContentKeywords.some(keyword => 
        questionLower.includes(keyword) || answerLower.includes(keyword)
      );
      
      if (containsMetaContent) {
        console.log('❌ REJECTED meta-content/error/recommendation:', question);
        return false;
      }
      
      // CRITICAL: Reject answers that are error messages or file references
      const errorPatterns = [
        /error/i,
        /\.(pdf|java|txt|doc)/i,  // File extensions
        /processing.*extraction/i,
        /encountered.*error/i,
        /not a function/i,
        /pdf document:/i
      ];
      
      const isErrorMessage = errorPatterns.some(pattern => pattern.test(answer));
      if (isErrorMessage) {
        console.log('❌ REJECTED error message in answer:', question, '→', answer.substring(0, 100));
        return false;
      }
      
      // Check if question is about document structure/formatting (BAD)
      const structureKeywords = [
        'unit', 'chapter', 'section', 'module', 'covered', 'discussed', 
        'topics in', 'document', 'page', 'what does this', 'what is this about',
        'title', 'heading', 'part of', 'divided into'
      ];
      
      const isStructuralQuestion = structureKeywords.some(keyword => {
        const patterns = [
          new RegExp(`what (is|are) ${keyword}`, 'i'),
          new RegExp(`${keyword} (is|are|about|covered|discussed)`, 'i'),
          new RegExp(`what (does|is) (this|the) ${keyword}`, 'i'),
          new RegExp(`${keyword}\\s*\\d+`, 'i'), // "Unit 1", "Chapter 2"
        ];
        return patterns.some(pattern => pattern.test(questionLower));
      });
      
      if (isStructuralQuestion) {
        console.log('❌ REJECTED structural/formatting question:', question);
        return false;
      }
      
      // Reject questions that are just labels/headings (ending with ":")
      if (question.endsWith(':') || answer.includes('- ') && answer.split('-').length > 3) {
        console.log('❌ REJECTED list/heading format:', question);
        return false;
      }
      
      // Check if answer is too generic (one or two words only = likely structural)
      if (answerWordCount < 30 && !answer.includes('.')) {
        console.log('❌ REJECTED generic answer (no sentence structure):', question, '→', answer);
        return false;
      }
      
      // Quality check: Answer should have sentence structure (periods)
      const sentenceCount = (answer.match(/[.!?]+/g) || []).length;
      if (sentenceCount < 2) {
        console.log('❌ REJECTED insufficient detail (only', sentenceCount, 'sentences):', question);
        return false;
      }
      
      // Check for meaningful question words (ensures it's a real question about concepts)
      const meaningfulQuestionStarters = [
        'what is', 'what are', 'how does', 'how do', 'why is', 'why are',
        'explain', 'describe', 'what happens', 'define', 'compare',
        'what makes', 'in what way', 'what causes', 'what role'
      ];
      
      const hasMeaningfulStart = meaningfulQuestionStarters.some(starter => 
        questionLower.startsWith(starter)
      );
      
      if (!hasMeaningfulStart) {
        console.log('⚠️ WARNING: Question may not be well-formed:', question);
        // Allow it but log warning
      }
      
      console.log('✅ ACCEPTED:', question.substring(0, 70) + '...');
      console.log('   Answer length:', answerWordCount, 'words,', sentenceCount, 'sentences');
      return true;
    });
    
    console.log('Valid flashcards after filtering:', validFlashcards.length);

    if (validFlashcards.length === 0) {
      throw new Error('No valid content-based flashcards generated. The content may be too structural or lack explanatory text.');
    }

    console.log(`✓ Successfully generated ${validFlashcards.length} AI flashcards`);
    console.log('Example card - Front:', validFlashcards[0].front);
    console.log('Example card - Back:', validFlashcards[0].back.substring(0, 100));

    return validFlashcards;

  } catch (error) {
    console.error('AI generation failed:', error);
    
    // Check if this is a validation error (content quality issue)
    const errorMessage = error instanceof Error ? error.message : String(error);
    
    if (errorMessage.includes('password-protected') || 
        errorMessage.includes('encrypted') ||
        errorMessage.includes('Insufficient educational content') ||
        errorMessage.includes('only structural elements') ||
        errorMessage.includes('error detected')) {
      // Don't create fallback cards for validation errors - throw the error
      console.error('❌ Content validation failed, not creating fallback cards');
      throw error;
    }
    
    // For other errors (API issues, parsing errors), try fallback
    console.log('Attempting fallback pattern-based generation...');
    return generateFallbackFlashcards(content, fileName);
  }
}

// Fallback pattern-based flashcard generation
function generateFallbackFlashcards(content: string, fileName: string): Array<{ front: string; back: string }> {
  console.log('=== FALLBACK FLASHCARD GENERATION ===');
  const flashcards: Array<{ front: string; back: string }> = [];
  const normalizedContent = content.replace(/\s+/g, ' ').trim();
  
  console.log('Normalized content length:', normalizedContent.length);
  
  // Validate content before creating fallback cards
  if (normalizedContent.length < 100) {
    console.error('❌ Fallback generation failed: Content too short');
    throw new Error('Insufficient content for flashcard generation');
  }
  
  // Check for error messages in fallback too
  const errorKeywords = ['password-protected', 'encrypted', 'corrupted', 'error occurred'];
  if (errorKeywords.some(keyword => normalizedContent.toLowerCase().includes(keyword))) {
    console.error('❌ Fallback generation failed: Content contains error messages');
    throw new Error('Cannot generate flashcards from error messages');
  }
  
  // Split content into paragraphs and sentences
  const paragraphs = content.split(/\n\n+/).filter(p => p.trim().length > 20);
  const sentences = normalizedContent.match(/[^.!?]+[.!?]+/g) || [];
  
  console.log('Paragraphs found:', paragraphs.length);
  console.log('Sentences found:', sentences.length);
  
  // Extract headings and titles
  const headings = content.split('\n')
    .filter(line => line.trim().length > 5 && line.trim().length < 100 && !line.includes('.'))
    .slice(0, 5);
  
  // 1. Create cards from headings/titles
  headings.forEach((heading, index) => {
    const headingText = heading.trim();
    if (headingText && index < paragraphs.length) {
      flashcards.push({
        front: `What is ${headingText.toLowerCase()}?`,
        back: paragraphs[index].substring(0, 300).trim()
      });
    }
  });
  
  // 2. Extract definitions
  const definitionPatterns = [
    /(.+?)\s+is\s+(.+?)[.!?]/gi,
    /(.+?)\s+means\s+(.+?)[.!?]/gi,
    /(.+?)\s+refers to\s+(.+?)[.!?]/gi,
    /(.+?)\s+is defined as\s+(.+?)[.!?]/gi,
  ];
  
  definitionPatterns.forEach(pattern => {
    const matches = [...content.matchAll(pattern)];
    matches.slice(0, 3).forEach(match => {
      if (match[1] && match[2]) {
        const term = match[1].trim();
        const definition = match[2].trim();
        
        if (term.length > 3 && term.length < 80 && !term.includes(',')) {
          flashcards.push({
            front: `What is ${term}?`,
            back: definition
          });
        }
      }
    });
  });
  
  // 3. Extract lists
  const numberedItems = content.match(/\d+\.\s*(.+?)(?=\n\d+\.|\n\n|$)/gs);
  if (numberedItems && numberedItems.length > 2) {
    flashcards.push({
      front: `List the key points from ${fileName}`,
      back: numberedItems.slice(0, 7).map(item => item.trim()).join('\n')
    });
  }
  
  // 4. Important sentences
  const keywords = ['important', 'significant', 'key', 'main', 'primary', 'essential', 'define', 'concept', 'theory'];
  const importantSentences = sentences.filter(sentence => {
    const lowerSentence = sentence.toLowerCase();
    return keywords.some(keyword => lowerSentence.includes(keyword));
  });
  
  importantSentences.slice(0, 5).forEach(sentence => {
    const trimmedSentence = sentence.trim();
    if (trimmedSentence.length > 30 && trimmedSentence.length < 300) {
      const words = trimmedSentence.split(' ');
      if (words.length > 5) {
        flashcards.push({
          front: `Explain: "${words.slice(0, 8).join(' ')}..."`,
          back: trimmedSentence
        });
      }
    }
  });
  
  // 5. Summary card
  if (sentences.length >= 3) {
    flashcards.push({
      front: `What is the main topic of ${fileName.replace(/\.[^/.]+$/, '')}?`,
      back: sentences.slice(0, 3).join(' ').substring(0, 400)
    });
  }
  
  // Remove duplicates
  const uniqueFlashcards: Array<{ front: string; back: string }> = [];
  const seenFronts = new Set<string>();
  
  flashcards.forEach(card => {
    const normalizedFront = card.front.toLowerCase().substring(0, 50);
    if (!seenFronts.has(normalizedFront) && card.back.length > 10) {
      seenFronts.add(normalizedFront);
      uniqueFlashcards.push(card);
    }
  });
  
  // If still not enough, create content chunks
  if (uniqueFlashcards.length < 3) {
    const chunkSize = Math.floor(normalizedContent.length / 5);
    for (let i = 0; i < 5 && uniqueFlashcards.length < 5; i++) {
      const chunk = normalizedContent.substring(i * chunkSize, (i + 1) * chunkSize).trim();
      if (chunk.length > 50) {
        uniqueFlashcards.push({
          front: `What is covered in part ${i + 1} of the document?`,
          back: chunk.substring(0, 300)
        });
      }
    }
  }
  
  const finalCards = uniqueFlashcards.slice(0, 12);
  console.log('Returning', finalCards.length, 'fallback flashcards');
  
  return finalCards;
}

// Wrapper function - keep original name for compatibility
function generateFlashcardsFromContent(content: string, fileName: string): Array<{ front: string; back: string }> {
  // This is synchronous but will be called from async context
  // Return fallback immediately - the async version will be called separately
  return generateFallbackFlashcards(content, fileName);
}

// Generate flashcards from uploaded file
app.post("/make-server-f646c9b9/upload/generate", verifyAuth, async (c) => {
  try {
    console.log('=== FLASHCARD GENERATION REQUEST ===');
    const userId = c.get('userId');
    const { file_path, file_type, file_name, deck_title } = await c.req.json();
    
    console.log('User ID:', userId);
    console.log('File path:', file_path);
    console.log('File type:', file_type);
    console.log('File name:', file_name);
    console.log('Deck title:', deck_title);
    
    if (!file_path || !deck_title) {
      console.log('ERROR: Missing required fields');
      return c.json({ error: 'File path and deck title are required' }, 400);
    }

    const supabase = getSupabaseAdmin();
    
    // Extract content from the file
    console.log('Starting content extraction...');
    let extractedContent = '';
    try {
      extractedContent = await processFileContent(file_path, file_type, file_name, supabase);
      console.log('Content extracted successfully, length:', extractedContent.length);
      console.log('Content preview (first 500 chars):', extractedContent.substring(0, 500));
      console.log('Content preview (middle section):', extractedContent.substring(Math.floor(extractedContent.length / 2), Math.floor(extractedContent.length / 2) + 300));
      console.log('Content preview (last 200 chars):', extractedContent.substring(Math.max(0, extractedContent.length - 200)));
      
      // Check if content looks like it's mostly headers
      const headerPattern = /^[A-Z\s\d\-:]+$/;
      const lines = extractedContent.split('\n').filter(l => l.trim().length > 0);
      const headerLines = lines.filter(l => headerPattern.test(l.trim()));
      const headerRatio = headerLines.length / Math.max(lines.length, 1);
      
      if (headerRatio > 0.7) {
        console.warn('⚠️ WARNING: Extracted content appears to be mostly headers/titles!');
        console.warn(`Header ratio: ${(headerRatio * 100).toFixed(1)}% (${headerLines.length}/${lines.length} lines)`);
        console.warn('This may result in poor flashcard quality. PDF might need OCR or have formatting issues.');
      } else {
        console.log(`✓ Content quality check passed. Header ratio: ${(headerRatio * 100).toFixed(1)}%`);
      }
    } catch (error) {
      console.log('Content extraction error:', error);
      extractedContent = `Unable to extract full content from ${file_name}. The file was uploaded successfully. Error: ${error instanceof Error ? error.message : 'Unknown error'}`;
    }

    // Create a new deck
    const deckId = crypto.randomUUID();
    const deck = {
      id: deckId,
      user_id: userId,
      title: deck_title,
      description: `Auto-generated from ${file_name}`,
      privacy: 'private',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      card_count: 0,
    };

    await kv.set(`deck:${deckId}`, deck);
    await kv.set(`user_deck:${userId}:${deckId}`, deckId);

    // Generate flashcards from extracted content using AI
    console.log('=== GENERATING FLASHCARDS ===');
    console.log('Content to process - Length:', extractedContent.length);
    console.log('Content to process - First 500 chars:', extractedContent.substring(0, 500));
    console.log('Content to process - Last 200 chars:', extractedContent.substring(Math.max(0, extractedContent.length - 200)));
    
    let generatedCards: Array<{ front: string; back: string }> = [];
    
    // Try AI generation first
    try {
      console.log('Attempting AI-powered flashcard generation...');
      generatedCards = await generateFlashcardsWithAI(extractedContent, file_name || 'document');
      console.log(`✓ Generated ${generatedCards.length} AI-powered flashcards`);
    } catch (aiError) {
      const errorMessage = aiError instanceof Error ? aiError.message : String(aiError);
      console.error('AI generation failed:', errorMessage);
      
      // Check if this is a content validation error - DON'T use fallback
      if (errorMessage.includes('password-protected') || 
          errorMessage.includes('encrypted') ||
          errorMessage.includes('Insufficient educational content') ||
          errorMessage.includes('only structural elements') ||
          errorMessage.includes('error detected') ||
          errorMessage.includes('lack explanatory text')) {
        
        console.error('❌ Content validation failed - stopping generation');
        
        // Throw proper error to frontend with helpful message
        return new Response(
          JSON.stringify({ 
            error: 'Content Extraction Error',
            message: errorMessage,
            details: [
              '📄 The PDF could not be processed for one of these reasons:',
              '',
              '❌ Password-protected or encrypted',
              '❌ Contains only images (needs OCR)',
              '❌ Contains only headings/table of contents',
              '❌ Corrupted or incompatible format',
              '❌ No explanatory text found',
              '',
              '✅ Solutions:',
              '• Upload pages with actual content paragraphs',
              '• Ensure PDF has readable text (not scanned images)',
              '• Remove password protection',
              '• Include sections with definitions and explanations'
            ].join('\n')
          }),
          { 
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          }
        );
      }
      
      // For other errors (API issues), try fallback
      console.log('Attempting fallback pattern-based generation...');
      try {
        generatedCards = generateFlashcardsFromContent(extractedContent, file_name || 'document');
        console.log(`✓ Generated ${generatedCards.length} fallback flashcards`);
      } catch (fallbackError) {
        console.error('❌ Fallback also failed:', fallbackError);
        return new Response(
          JSON.stringify({ 
            error: 'Flashcard Generation Failed',
            message: 'Unable to generate flashcards from this content',
            details: 'Both AI and pattern-based generation failed. The content may be insufficient or improperly formatted.'
          }),
          { 
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          }
        );
      }
    }
    
    // Log first card as example
    if (generatedCards.length > 0) {
      console.log('Example flashcard:');
      console.log('Front:', generatedCards[0].front);
      console.log('Back:', generatedCards[0].back.substring(0, 100));
    }

    console.log('Saving flashcards to database...');
    const cards = [];
    for (const generatedCard of generatedCards) {
      const cardId = crypto.randomUUID();
      const card = {
        id: cardId,
        deck_id: deckId,
        front: generatedCard.front,
        back: generatedCard.back,
        difficulty: 'medium',
        created_at: new Date().toISOString(),
        next_review: new Date().toISOString(),
        interval: 1,
        ease_factor: 2.5,
        reviews: 0,
      };

      await kv.set(`card:${cardId}`, card);
      await kv.set(`deck_card:${deckId}:${cardId}`, cardId);
      cards.push(card);
    }
    console.log(`Saved ${cards.length} cards to database`);

    // Update deck card count
    deck.card_count = cards.length;
    await kv.set(`deck:${deckId}`, deck);
    console.log('Updated deck card count');

    // Update user stats
    const userData = await kv.get(`user:${userId}`);
    if (userData) {
      userData.stats.total_decks = (userData.stats.total_decks || 0) + 1;
      userData.stats.total_cards = (userData.stats.total_cards || 0) + cards.length;
      await kv.set(`user:${userId}`, userData);
      console.log('Updated user stats');
    }

    const response = { 
      success: true, 
      deck,
      cards,
      extracted_content: extractedContent.substring(0, 500), // Send preview of content
      message: `Generated ${cards.length} flashcards from ${file_name}`
    };
    
    console.log('=== FLASHCARD GENERATION SUCCESS ===');
    console.log(`Returning ${cards.length} cards in deck "${deck_title}"`);
    
    return c.json(response);
  } catch (error) {
    console.log('=== FLASHCARD GENERATION ERROR ===');
    console.log('Error details:', error);
    console.log('Error message:', error instanceof Error ? error.message : 'Unknown error');
    console.log('Error stack:', error instanceof Error ? error.stack : 'No stack trace');
    
    // Provide user-friendly error messages
    let userMessage = 'Failed to generate flashcards';
    let helpText = '';
    
    if (error instanceof Error) {
      const errMsg = error.message;
      
      // PDF extraction failures
      if (errMsg.includes('Unable to extract readable text') || 
          errMsg.includes('Cannot process this PDF')) {
        userMessage = '📄 Cannot read PDF content';
        helpText = errMsg; // Already has helpful guidance
      }
      // Content validation failures
      else if (errMsg.includes('Insufficient content') || 
               errMsg.includes('Content too short')) {
        userMessage = '⚠️ Insufficient content for flashcard generation';
        helpText = 'The file appears to be empty or contains very little text. Please upload a file with more educational content.';
      }
      // Error message detection
      else if (errMsg.includes('error messages') || 
               errMsg.includes('Content extraction failed')) {
        userMessage = '🚫 Cannot generate flashcards from this file';
        helpText = 'The file content could not be extracted properly. Please ensure the PDF is not password-protected, corrupted, or scanned images without OCR.';
      }
      // OpenAI API errors
      else if (errMsg.includes('OpenAI') || errMsg.includes('API')) {
        userMessage = '🤖 AI service unavailable';
        helpText = 'The AI flashcard generation service encountered an error. Please try again in a few moments.';
      }
      // Generic errors
      else {
        userMessage = errMsg;
      }
    }
    
    return c.json({ 
      error: userMessage,
      help: helpText,
      technical_details: error instanceof Error ? error.stack : undefined
    }, 500);
  }
});

// Delete all uploaded files for the current user
app.delete("/make-server-f646c9b9/upload/all", verifyAuth, async (c) => {
  try {
    console.log('=== DELETE ALL FILES REQUEST ===');
    const userId = c.get('userId');
    console.log('User ID:', userId);
    
    const supabase = getSupabaseAdmin();
    
    // List all files in the user's folder
    const { data: files, error: listError } = await supabase.storage
      .from(STORAGE_BUCKET_NAME)
      .list(userId);
    
    if (listError) {
      console.log('Error listing files:', listError);
      return c.json({ 
        error: 'Failed to list files',
        details: listError.message 
      }, 500);
    }
    
    if (!files || files.length === 0) {
      console.log('No files found for user');
      return c.json({ 
        success: true, 
        message: 'No files to delete',
        deleted_count: 0
      });
    }
    
    console.log(`Found ${files.length} files to delete`);
    
    // Delete all files
    const filePaths = files.map(file => `${userId}/${file.name}`);
    const { data: deleteData, error: deleteError } = await supabase.storage
      .from(STORAGE_BUCKET_NAME)
      .remove(filePaths);
    
    if (deleteError) {
      console.log('Error deleting files:', deleteError);
      return c.json({ 
        error: 'Failed to delete files',
        details: deleteError.message 
      }, 500);
    }
    
    // Clear the file cache for this user
    const cacheKeysToDelete: string[] = [];
    for (const [key] of fileCache.entries()) {
      if (key.startsWith(`${userId}/`)) {
        cacheKeysToDelete.push(key);
      }
    }
    
    cacheKeysToDelete.forEach(key => fileCache.delete(key));
    console.log(`Cleared ${cacheKeysToDelete.length} files from cache`);
    
    console.log(`Successfully deleted ${files.length} files`);
    return c.json({ 
      success: true, 
      message: `Deleted ${files.length} file(s)`,
      deleted_count: files.length,
      deleted_files: files.map(f => f.name)
    });
  } catch (error) {
    console.log('=== DELETE FILES ERROR ===');
    console.log('Error details:', error);
    return c.json({ 
      error: error instanceof Error ? error.message : 'Failed to delete files'
    }, 500);
  }
});

// Delete all flashcards and decks for the current user
app.delete("/make-server-f646c9b9/flashcards/all", verifyAuth, async (c) => {
  try {
    console.log('=== DELETE ALL FLASHCARDS REQUEST ===');
    const userId = c.get('userId');
    console.log('User ID:', userId);
    
    const supabase = getSupabaseAdmin();
    
    // First, get all decks for the user to count flashcards
    const { data: decks, error: decksError } = await supabase
      .from('decks')
      .select('id')
      .eq('user_id', userId);
    
    if (decksError) {
      console.log('Error fetching decks:', decksError);
      return c.json({ 
        error: 'Failed to fetch decks',
        details: decksError.message 
      }, 500);
    }
    
    if (!decks || decks.length === 0) {
      console.log('No decks found for user');
      return c.json({ 
        success: true, 
        message: 'No decks or flashcards to delete',
        deleted_decks: 0,
        deleted_flashcards: 0
      });
    }
    
    const deckIds = decks.map(d => d.id);
    console.log(`Found ${decks.length} decks to delete`);
    
    // Count flashcards before deletion
    const { count: flashcardCount, error: countError } = await supabase
      .from('flashcards')
      .select('*', { count: 'exact', head: true })
      .in('deck_id', deckIds);
    
    if (countError) {
      console.log('Error counting flashcards:', countError);
    }
    
    console.log(`Found ${flashcardCount || 0} flashcards to delete`);
    
    // Delete all flashcards (cascade delete should handle this, but doing it explicitly)
    const { error: flashcardsError } = await supabase
      .from('flashcards')
      .delete()
      .in('deck_id', deckIds);
    
    if (flashcardsError) {
      console.log('Error deleting flashcards:', flashcardsError);
      return c.json({ 
        error: 'Failed to delete flashcards',
        details: flashcardsError.message 
      }, 500);
    }
    
    // Delete all decks
    const { error: deleteDecksError } = await supabase
      .from('decks')
      .delete()
      .eq('user_id', userId);
    
    if (deleteDecksError) {
      console.log('Error deleting decks:', deleteDecksError);
      return c.json({ 
        error: 'Failed to delete decks',
        details: deleteDecksError.message 
      }, 500);
    }
    
    console.log(`Successfully deleted ${decks.length} decks and ${flashcardCount || 0} flashcards`);
    return c.json({ 
      success: true, 
      message: `Deleted ${decks.length} deck(s) and ${flashcardCount || 0} flashcard(s)`,
      deleted_decks: decks.length,
      deleted_flashcards: flashcardCount || 0
    });
  } catch (error) {
    console.log('=== DELETE FLASHCARDS ERROR ===');
    console.log('Error details:', error);
    return c.json({ 
      error: error instanceof Error ? error.message : 'Failed to delete flashcards'
    }, 500);
  }
});

Deno.serve(app.fetch);
