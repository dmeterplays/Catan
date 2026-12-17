/**
 * ============================================================================
 * CATAN CLIENT APPLICATION
 * ============================================================================
 * 
 * Main React application for the Catan game client.
 * Handles:
 * - Socket.io connection management
 * - Game state management
 * - Session persistence (localStorage)
 * - Global notifications
 * - Keep-alive pings (for Render free tier)
 */

import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { io } from 'socket.io-client';
import Lobby from './components/Lobby';
import GameBoard from './components/GameBoard';
import './App.css';

// Local development connects to the local backend automatically. Production
// keeps using the hosted server unless VITE_SERVER_URL explicitly overrides it.
const DEFAULT_SERVER_URL = import.meta.env.VITE_SERVER_URL
  || (import.meta.env.DEV ? 'http://localhost:3001' : 'https://catan-da-pibi.enzonic.dev');

// Keep server alive by pinging every 4 minutes (Render free tier spins down after 15 min)
const KEEP_ALIVE_INTERVAL = 4 * 60 * 1000;

function App() {
  // ============================================================================
  // STATE MANAGEMENT
  // ============================================================================
  
  const [socket, setSocket] = useState(null);           // Socket.io connection
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [connected, setConnected] = useState(false);
  const [connectionError, setConnectionError] = useState('');     // Connection status
  const [gameState, setGameState] = useState(null);      // Current game state from server
  const [playerId, setPlayerId] = useState(null);        // This player's unique ID
  const [gameCode, setGameCode] = useState(null);        // Current game room code
  const [error, setError] = useState(null);              // Error messages for display
  const [chatMessages, setChatMessages] = useState([]);  // Chat message history
  const [notifications, setNotifications] = useState([]); // Toast notifications
  const [serverFull, setServerFull] = useState(false);   // Server capacity flag

  // ============================================================================
  // SOCKET CONNECTION & EVENT HANDLERS
  // ============================================================================
  
  useEffect(() => {
    setConnected(false);
    setConnectionError('');
    const newSocket = io(serverUrl, {
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 6000,
      timeout: 12000
    });
    
    newSocket.on('connect', () => {
      console.log('Connected to server');
      setConnected(true);
      setConnectionError('');
      setServerFull(false);
      
      // Try to reconnect to existing game
      const savedGame = localStorage.getItem('catanGame');
      if (savedGame) {
        const { gameCode, playerId } = JSON.parse(savedGame);
        newSocket.emit('reconnect', { gameCode, playerId }, (response) => {
          if (response.success) {
            setGameCode(gameCode);
            setPlayerId(playerId);
            setGameState(response.gameState);
          } else {
            localStorage.removeItem('catanGame');
            setGameState(null);
            setGameCode(null);
            setPlayerId(null);
            setChatMessages([]);
            setError('Você não está mais nesta sala. Peça ao anfitrião um novo código para entrar novamente.');
          }
        });
      }
    });
    
    newSocket.on('connect_error', (err) => {
      console.error('Socket.IO connection failed:', err);
      setConnected(false);
      setConnectionError(`Falha ao conectar (${err.message || 'erro desconhecido'}). Verifique o endereço e o Socket.IO.`);
    });

    newSocket.on('disconnect', (reason) => {
      setConnectionError(`Conexão interrompida: ${reason}`);
      console.log('Disconnected from server');
      setConnected(false);
    });
    
    newSocket.on('serverFull', ({ message }) => {
      console.log('Server is full:', message);
      setServerFull(true);
      setConnected(false);
    });
    
    newSocket.on('gameState', (state) => {
      setGameState(state);
    });
    
    newSocket.on('playerJoined', ({ playerName }) => {
      addNotification(`${playerName} entrou na partida`);
    });
    
    newSocket.on('playerDisconnected', ({ playerName }) => {
      addNotification(`${playerName} desconectou`);
    });
    
    newSocket.on('playerReconnected', ({ playerName }) => {
      addNotification(`${playerName} reconectou`);
    });
    
    newSocket.on('kickedFromGame', () => {
      localStorage.removeItem('catanGame');
      setGameState(null);
      setGameCode(null);
      setPlayerId(null);
      setChatMessages([]);
      setError('Você foi removido da sala pelo anfitrião.');
    });
    
    newSocket.on('gameStarted', () => {
      addNotification('Partida iniciada! Posicione sua primeira aldeia.');
    });
    
    newSocket.on('diceRolled', ({ roll, playerId: rollerId }) => {
      // Notification handled in GameBoard
    });
    
    newSocket.on('chatMessage', (msg) => {
      setChatMessages(prev => [...prev, msg]);
    });
    
    newSocket.on('tradeProposed', ({ from, offer, request }) => {
      // Handled in GameBoard
    });
    
    newSocket.on('tradeAccepted', ({ by }) => {
      addNotification('Troca concluída!');
    });
    
    newSocket.on('tradeCancelled', () => {
      addNotification('Troca cancelada');
    });
    
    setSocket(newSocket);
    
    return () => {
      newSocket.close();
    };
  }, [serverUrl]);

  // ============================================================================
  // KEEP-ALIVE PING (prevents Render free tier from sleeping)
  // ============================================================================
  
  useEffect(() => {
    const pingServer = async () => {
      try {
        await fetch(`${serverUrl}/ping`);
        console.log('Keep-alive ping sent');
      } catch (err) {
        console.log('Keep-alive ping failed:', err.message);
      }
    };

    // Initial ping
    pingServer();

    // Set up interval
    const interval = setInterval(pingServer, KEEP_ALIVE_INTERVAL);

    return () => clearInterval(interval);
  }, [serverUrl]);

  // ============================================================================
  // NOTIFICATION HELPERS
  // ============================================================================
  
  /** Add a toast notification that auto-dismisses after 4 seconds */
  const addNotification = useCallback((message) => {
    const id = Date.now();
    setNotifications(prev => [...prev, { id, message }]);
    setTimeout(() => {
      setNotifications(prev => prev.filter(n => n.id !== id));
    }, 4000);
  }, []);

  // ============================================================================
  // GAME ACTIONS
  // ============================================================================
  
  /** Create a new game room as the host */
  const handleCreateGame = useCallback((playerName, isExtended = false, enableSpecialBuild = true, mapType = 'random', autoSetup = false, isCitiesAndKnights = false, turnTimeLimit = 120, isSeafarers = false, discardTimeLimit = 20, robberTimeLimit = 30, victoryTarget = null) => {
    if (!socket) return;
    
    socket.emit('createGame', { playerName, isExtended, enableSpecialBuild, mapType, autoSetup, isCitiesAndKnights, turnTimeLimit, isSeafarers, discardTimeLimit, robberTimeLimit, victoryTarget }, (response) => {
      if (response.success) {
        setGameCode(response.gameCode);
        setPlayerId(response.playerId);
        setGameState(response.gameState);
        localStorage.setItem('catanGame', JSON.stringify({
          gameCode: response.gameCode,
          playerId: response.playerId
        }));
      } else {
        setError(response.error);
      }
    });
  }, [socket]);

  /** Join an existing game room using a code */
  const handleJoinGame = useCallback((code, playerName) => {
    if (!socket) return;
    
    socket.emit('joinGame', { gameCode: code, playerName }, (response) => {
      if (response.success) {
        setGameCode(response.gameCode);
        setPlayerId(response.playerId);
        setGameState(response.gameState);
        localStorage.setItem('catanGame', JSON.stringify({
          gameCode: response.gameCode,
          playerId: response.playerId
        }));
      } else {
        setError(response.error);
      }
    });
  }, [socket]);

  /** Leave the current game and return to lobby */
  const handleLeaveGame = useCallback(() => {
    setGameState(null);
    setGameCode(null);
    setPlayerId(null);
    setChatMessages([]);
    localStorage.removeItem('catanGame');
  }, []);

  // ============================================================================
  // RENDER
  // ============================================================================
  
  // Server at capacity - show retry screen
  if (serverFull) {
    return (
      <div className="loading-screen server-full">
        <div className="loading-content">
          <h1>CATAN</h1>
          <div className="server-full-icon">🏰</div>
          <h2>Servidor Lotado</h2>
          <p>Há jogadores demais online no momento!</p>
          <p className="server-full-hint">Tente novamente em alguns minutos.</p>
          <button 
            className="retry-btn"
            onClick={() => window.location.reload()}
          >
            🔄 Tentar Novamente
          </button>
        </div>
      </div>
    );
  }

  // Removed blocking connecting screen, now handled in Lobby

  // No active game - show lobby for creating/joining games
  if (!gameState) {
    return (
      <Lobby 
        onCreateGame={handleCreateGame}
        onJoinGame={handleJoinGame}
        error={error}
        setError={setError}
        serverUrl={serverUrl}
        setServerUrl={setServerUrl}
        connected={connected}
        connectionError={connectionError}
      />
    );
  }

  // Active game - render the game board
  return (
    <>
      <div className="app">
        <GameBoard 
          socket={socket}
          gameState={gameState}
          playerId={playerId}
          gameCode={gameCode}
          chatMessages={chatMessages}
          onLeaveGame={handleLeaveGame}
          addNotification={addNotification}
        />
      </div>
      
      {/* Toast notifications - rendered via Portal to document.body for proper z-index */}
      {createPortal(
        <div className="notifications">
          {notifications.map(n => (
            <div key={n.id} className="notification fade-in">
              {n.message}
            </div>
          ))}
        </div>,
        document.body
      )}
    </>
  );
}

export default App;
