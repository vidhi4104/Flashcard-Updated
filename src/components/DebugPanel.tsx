import { useState } from 'react';
import { Button } from './ui/button';
import { AlertCircle, Database, Trash2, Eye, Loader2 } from 'lucide-react';
import { toast } from 'sonner@2.0.3';
import { projectId } from '../utils/supabase/info';
import { getAuthToken } from '../utils/api';

const API_BASE = `https://${projectId}.supabase.co/functions/v1/make-server-f646c9b9`;

export function DebugPanel() {
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [userData, setUserData] = useState<any>(null);

  const fetchUserData = async () => {
    setLoading(true);
    try {
      const token = getAuthToken();
      if (!token) {
        toast.error('Please log in first');
        return;
      }

      const response = await fetch(`${API_BASE}/debug/user-data`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      // Check if response is JSON
      const contentType = response.headers.get('content-type');
      if (!contentType || !contentType.includes('application/json')) {
        console.error('Received non-JSON response:', await response.text());
        toast.error('Debug endpoint not available');
        return;
      }

      const data = await response.json();
      
      if (data.success) {
        setUserData(data.data);
        toast.success(`Loaded: ${data.data.totalDecks} decks, ${data.data.totalCards} cards`);
      } else {
        toast.error(data.error || 'Failed to fetch data');
      }
    } catch (error) {
      console.error('Fetch error:', error);
      toast.error('Debug feature not available - endpoint may not be deployed');
    } finally {
      setLoading(false);
    }
  };

  const clearAllData = async () => {
    if (!confirm('⚠️ This will DELETE ALL your flashcards and decks! Are you sure?')) {
      return;
    }

    setLoading(true);
    try {
      const token = getAuthToken();
      if (!token) {
        toast.error('Please log in first');
        return;
      }

      const response = await fetch(`${API_BASE}/debug/clear-data`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });

      // Check if response is JSON
      const contentType = response.headers.get('content-type');
      if (!contentType || !contentType.includes('application/json')) {
        console.error('Received non-JSON response:', await response.text());
        toast.error('Debug endpoint not available');
        return;
      }

      const data = await response.json();
      
      if (data.success) {
        toast.success(`Cleared ${data.deleted.decks} decks and ${data.deleted.cards} cards`);
        setUserData(null);
        // Refresh the page to reload data
        setTimeout(() => window.location.reload(), 1500);
      } else {
        toast.error(data.error || 'Failed to clear data');
      }
    } catch (error) {
      console.error('Clear error:', error);
      toast.error('Debug feature not available - endpoint may not be deployed');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) {
    return (
      <div className="fixed bottom-4 right-4 z-50">
        <Button
          onClick={() => setIsOpen(true)}
          variant="outline"
          size="sm"
          className="bg-yellow-50 border-yellow-300 text-yellow-700 hover:bg-yellow-100"
        >
          <Database className="w-4 h-4 mr-2" />
          Debug
        </Button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-4 right-4 z-50 bg-white border-2 border-yellow-300 rounded-lg shadow-xl p-4 w-96 max-h-96 overflow-auto">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <AlertCircle className="w-5 h-5 text-yellow-600" />
          <h3 className="font-semibold text-gray-900">Debug Panel</h3>
        </div>
        <Button
          onClick={() => setIsOpen(false)}
          variant="ghost"
          size="sm"
          className="h-6 w-6 p-0"
        >
          ×
        </Button>
      </div>

      <div className="space-y-3">
        <Button
          onClick={fetchUserData}
          disabled={loading}
          variant="outline"
          size="sm"
          className="w-full"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          ) : (
            <Eye className="w-4 h-4 mr-2" />
          )}
          View Database Data
        </Button>

        <Button
          onClick={clearAllData}
          disabled={loading}
          variant="outline"
          size="sm"
          className="w-full bg-red-50 border-red-300 text-red-700 hover:bg-red-100"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          ) : (
            <Trash2 className="w-4 h-4 mr-2" />
          )}
          Clear All Data
        </Button>

        {userData && (
          <div className="mt-4 p-3 bg-gray-50 rounded border border-gray-200">
            <h4 className="text-sm font-semibold text-gray-900 mb-2">Current Data:</h4>
            <div className="text-xs text-gray-700 space-y-1">
              <p>📚 Total Decks: {userData.totalDecks}</p>
              <p>📝 Total Cards: {userData.totalCards}</p>
              
              {userData.decks && userData.decks.length > 0 && (
                <div className="mt-3 space-y-2 max-h-40 overflow-y-auto">
                  <p className="font-semibold text-gray-900">Decks:</p>
                  {userData.decks.map((deck: any, index: number) => (
                    <div key={index} className="p-2 bg-white rounded border border-gray-200">
                      <p className="font-medium">{deck.title}</p>
                      <p className="text-gray-600">{deck.cards?.length || 0} cards</p>
                      {deck.cards && deck.cards.length > 0 && (
                        <div className="mt-1 text-xs">
                          <p className="text-gray-500">First card:</p>
                          <p className="text-gray-700 truncate">Q: {deck.cards[0].front?.substring(0, 50)}...</p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="mt-4 p-2 bg-yellow-50 border border-yellow-200 rounded text-xs text-yellow-800">
          <p className="font-semibold mb-1">⚠️ Troubleshooting:</p>
          <ol className="list-decimal list-inside space-y-1">
            <li>Click "View Database Data" to see what's stored</li>
            <li>If you see old ML flashcards, click "Clear All Data"</li>
            <li>Upload your PDF again after clearing</li>
          </ol>
        </div>
      </div>
    </div>
  );
}