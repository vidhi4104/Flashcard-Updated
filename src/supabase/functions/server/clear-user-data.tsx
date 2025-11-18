// Utility endpoint to clear user data from KV store
// Use this to debug data issues

import { Hono } from "npm:hono";
import { cors } from "npm:hono/cors";
import * as kv from "./kv_store.tsx";

const app = new Hono();

app.use("/*", cors({
  origin: "*",
  allowHeaders: ["Content-Type", "Authorization"],
  allowMethods: ["POST", "OPTIONS"],
}));

// Clear all data for a specific user
app.post("/clear-user-data", async (c) => {
  try {
    const { userId } = await c.req.json();
    
    if (!userId) {
      return c.json({ error: 'User ID required' }, 400);
    }

    console.log(`Clearing all data for user: ${userId}`);
    
    // Get all user's decks
    const userDeckKeys = await kv.getByPrefix(`user_deck:${userId}:`);
    console.log(`Found ${userDeckKeys.length} deck keys`);
    
    let deletedDecks = 0;
    let deletedCards = 0;
    
    // Delete each deck and its cards
    for (const deckId of userDeckKeys) {
      console.log(`Processing deck: ${deckId}`);
      
      // Get all cards in this deck
      const cardKeys = await kv.getByPrefix(`deck_card:${deckId}:`);
      console.log(`  Found ${cardKeys.length} cards in deck ${deckId}`);
      
      // Delete all cards
      for (const cardId of cardKeys) {
        await kv.del(`card:${cardId}`);
        await kv.del(`deck_card:${deckId}:${cardId}`);
        deletedCards++;
      }
      
      // Delete the deck itself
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
      console.log('Reset user stats');
    }
    
    console.log(`Cleanup complete: ${deletedDecks} decks, ${deletedCards} cards deleted`);
    
    return c.json({
      success: true,
      message: `Cleared all data for user ${userId}`,
      deleted: {
        decks: deletedDecks,
        cards: deletedCards
      }
    });
    
  } catch (error) {
    console.error('Error clearing user data:', error);
    return c.json({ 
      error: error instanceof Error ? error.message : 'Failed to clear data' 
    }, 500);
  }
});

Deno.serve(app.fetch);
