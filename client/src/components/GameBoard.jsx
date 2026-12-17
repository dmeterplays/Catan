import { useState, useEffect, useCallback, useRef } from 'react';
import HexBoard from './HexBoard';
import PlayerPanel from './PlayerPanel';
import ResourceCards from './ResourceCards';
import CardArt from './CardArt';
import ActionPanel from './ActionPanel';
import TradeModal from './TradeModal';
import DiceDisplay from './DiceDisplay';
import Chat from './Chat';
import DevCardModal from './DevCardModal';
import DiscardModal from './DiscardModal';
import CardReveal from './CardReveal';
import InfoPopup, { useInfoPopup, INFO_DATA } from './InfoPopup';
import Confetti from './Confetti';
import { nomeRecurso, nomeTrilha } from '../i18n';
import './GameBoard.css';
import ConstructionCosts from './ConstructionCosts';
import { playGameAudio, preloadGameAudio } from './gameAudioFiles';

const AVAILABLE_COLORS = [
  { value: '#e63946', label: 'Vermelho' },
  { value: '#457b9d', label: 'Azul' },
  { value: '#f4a261', label: 'Laranja' },
  { value: '#2a9d8f', label: 'Verde-água' },
  { value: '#6a994e', label: 'Verde' },
  { value: '#9d4edd', label: 'Roxo' },
  { value: '#f25ca2', label: 'Rosa' },
  { value: '#f2cf3a', label: 'Amarelo' },
  { value: '#25292f', label: 'Preto' },
  { value: '#f5f4ed', label: 'Branco' },
  { value: '#8d572e', label: 'Marrom' },
  { value: '#13c7ee', label: 'Ciano' },
  { value: '#e07b53', label: 'Coral' },
  { value: '#4a90d9', label: 'Azul-aço' }
];

function GameBoard({ socket, gameState, playerId, gameCode, chatMessages, onLeaveGame, addNotification }) {
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem('catanSoundsEnabled') !== 'false');
  const [soundVolume, setSoundVolume] = useState(() => {
    const stored = Number(localStorage.getItem('catanSoundsVolume'));
    return Number.isFinite(stored) && localStorage.getItem('catanSoundsVolume') !== null
      ? Math.max(0, Math.min(1, stored)) : 0.45;
  });
  const soundVolumeRef = useRef(soundVolume);
  const soundEnabledRef = useRef(soundEnabled);
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    soundVolumeRef.current = soundVolume;
    localStorage.setItem('catanSoundsEnabled', String(soundEnabled));
    localStorage.setItem('catanSoundsVolume', String(soundVolume));
  }, [soundEnabled, soundVolume]);
  useEffect(() => {
    preloadGameAudio();
    if (!socket) return;
    const onSound = ({sound}) => {
      if (soundEnabledRef.current) playGameAudio(sound, soundVolumeRef.current);
    };
    socket.on('gameSound', onSound);
    return () => socket.off('gameSound', onSound);
  }, [socket]);
  const previewSound = (name) => playGameAudio(name, soundVolume);
  const [selectedAction, setSelectedAction] = useState(null); // settlement, road, city, ship
  const [selectedShipEdge,setSelectedShipEdge] = useState(null);
  const [selectedKnight,setSelectedKnight] = useState(null);
  const [mobilePanel, setMobilePanel] = useState(null);
  const [mobileInfoMode, setMobileInfoMode] = useState(false);
  const [dismissedBarbarianResult, setDismissedBarbarianResult] = useState(false);
  const [lastPlacedSettlement, setLastPlacedSettlement] = useState(null);
  const [showTradeModal, setShowTradeModal] = useState(false);
  const [showDevCardModal, setShowDevCardModal] = useState(false);
  const [pendingRobberHex, setPendingRobberHex] = useState(null);
  const [playersOnHex, setPlayersOnHex] = useState([]);
  const [showChat, setShowChat] = useState(true);
  const [resourceGainNotification, setResourceGainNotification] = useState(null);
  const [cardFlight, setCardFlight] = useState(null);
  const flightSequence = useRef(0);
  const flightTimer = useRef(null);
  useEffect(() => () => clearTimeout(flightTimer.current), []);
  const [revealedCard, setRevealedCard] = useState(null);
  const [lastTradeOfferId, setLastTradeOfferId] = useState(null);
  const [dismissedTradeId, setDismissedTradeId] = useState(null);
  const [showDice, setShowDice] = useState(false);
  const [showBuildCosts, setShowBuildCosts] = useState(false);
  const [clockNow, setClockNow] = useState(Date.now());

  useEffect(() => { const id = setInterval(() => setClockNow(Date.now()), 500); return () => clearInterval(id); }, []);
  const [lastNotifiedRoll, setLastNotifiedRoll] = useState(null);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [lastMessageCount, setLastMessageCount] = useState(0);
  
  // Info popup for right-click
  const { popup: infoPopup, showInfo, showHexInfo, closePopup: closeInfoPopup } = useInfoPopup();
  
  // Animate real cards between bank and player destinations. Never expose an opponent's card identity.
  const previousHands = useRef(null);
  useEffect(() => {
    const current = gameState.players.map((p, index) => {
      const resourceCounts = index === gameState.myIndex && typeof p.resources === 'object' ? { ...p.resources } : null;
      const total = typeof p.resources === 'number' ? p.resources : Object.values(p.resources || {}).reduce((sum, value) => sum + value, 0);
      return { id: p.id, total, resourceCounts };
    });
    const before = previousHands.current;
    previousHands.current = current;
    if (!before || gameState.phase === 'waiting') return;
    const bank = document.querySelector('[data-bank-resource="lumber"]');
    const flights = [];
    current.forEach((hand, index) => {
      const old = before.find(p => p.id === hand.id);
      if (!old) return;
      const destination = index === gameState.myIndex
        ? document.querySelector('[data-hand-target]')
        : Array.from(document.querySelectorAll('[data-player-target]')).find(el => el.getAttribute('data-player-target') === hand.id);
      if (!destination) return;
      const specific = hand.resourceCounts && old.resourceCounts
        ? Object.keys(hand.resourceCounts).filter(key => hand.resourceCounts[key] > (old.resourceCounts[key] || 0))
          .map(key => ({ type:key, amount:hand.resourceCounts[key] - (old.resourceCounts[key] || 0) }))
        : [{ type:'hidden', amount:Math.max(0, hand.total - old.total) }];
      specific.forEach(({type, amount}) => {
        if (amount <= 0) return;
        const source = document.querySelector('[data-bank-resource="' + type + '"]') || bank;
        if (!source) return;
        const from = source.getBoundingClientRect();
        const to = destination.getBoundingClientRect();
        flights.push({
          id: ++flightSequence.current, type, amount,
          x: from.left + from.width/2 - 20, y: from.top + from.height/2 - 25,
          dx: to.left + to.width/2 - from.left - from.width/2,
          dy: to.top + to.height/2 - from.top - from.height/2
        });
      });
    });
    if (!flights.length) return;
    clearTimeout(flightTimer.current);
    setCardFlight(flights);
    flightTimer.current = setTimeout(() => setCardFlight(null), 1500);
  }, [gameState.players, gameState.myIndex, gameState.phase]);
  const myPlayer = gameState.players[gameState.myIndex];
  const currentPlayer = gameState.phase !== 'waiting' ? gameState.players[gameState.currentPlayerIndex] : null;
  const isMyTurn = gameState.phase !== 'waiting' && gameState.currentPlayerIndex === gameState.myIndex;
  const isSetup = gameState.phase === 'setup';
  const isWaiting = gameState.phase === 'waiting';
  const isHost = gameState.players[0]?.id === playerId;
  const remainingSeconds = gameState.turnDeadline ? Math.max(0, Math.ceil((gameState.turnDeadline - clockNow) / 1000)) : null;
  const clockLabel = remainingSeconds === null ? 'Sem limite' : `${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`;

  const needsToDiscard = gameState.discardingPlayers?.some(
    d => d.playerIndex === gameState.myIndex
  );
  
  // 5-8 player extension: Special Building Phase
  const isSpecialBuildPhase = gameState.specialBuildingPhase && gameState.turnPhase === 'specialBuild';
  const isMySpecialBuild = isSpecialBuildPhase && gameState.specialBuildIndex === gameState.myIndex;
  const canBuildNow = isMyTurn || isMySpecialBuild;

  // Only a NEW authoritative dice roll displays the result. Switching to
  // robber, discard or a development-card phase must not replay old dice.
  const lastDisplayedRoll = useRef(gameState.rollSerial || 0);
  useEffect(() => {
    const serial = gameState.rollSerial || 0;
    if (serial <= lastDisplayedRoll.current || !gameState.diceRoll) return;
    lastDisplayedRoll.current = serial;
    setShowDice(true);
    setDismissedBarbarianResult(false);
    const timeout = setTimeout(() => setShowDice(false), 4300);
    return () => clearTimeout(timeout);
  }, [gameState.rollSerial]);

  // Listen for personal resource received events (shows center popup for your own gains)
  useEffect(() => {
    const handleResourcesReceived = ({ gains, fromRoll }) => {
      const resourceNames = { brick: '🧱', lumber: '🪵', wool: '🐑', grain: '🌾', ore: '⛏️' };
      const gainsList = Object.entries(gains)
        .filter(([_, amount]) => amount > 0)
        .map(([resource, amount]) => `${resourceNames[resource]} ${amount}`)
        .join(' ');
      
      if (gainsList) {
        // Show center popup for your own resources
        setResourceGainNotification({ gains, fromRoll, gainsList });
        setTimeout(() => setResourceGainNotification(null), 4000);
      }
    };
    
    socket.on('resourcesReceived', handleResourcesReceived);
    return () => socket.off('resourcesReceived', handleResourcesReceived);
  }, [socket]);

  // Listen for all resource distributions (public info - everyone sees who got what)
  useEffect(() => {
    const handleResourcesDistributed = ({ fromRoll, allGains }) => {
      const resourceNames = { brick: '🧱', lumber: '🪵', wool: '🐑', grain: '🌾', ore: '⛏️' };
      
      allGains.forEach(({ playerName, playerId: gainPlayerId, gains }) => {
        const gainsList = Object.entries(gains)
          .filter(([_, amount]) => amount > 0)
          .map(([resource, amount]) => `${resourceNames[resource]}${amount}`)
          .join(' ');
        
        if (gainPlayerId === playerId) {
          // Your own gains
          addNotification(`🎲 Você recebeu: ${gainsList}`);
        } else {
          // Other player's gains
          addNotification(`🎲 ${playerName} recebeu: ${gainsList}`);
        }
      });
    };
    
    socket.on('resourcesDistributed', handleResourcesDistributed);
    return () => socket.off('resourcesDistributed', handleResourcesDistributed);
  }, [socket, playerId, addNotification]);

  // Listen for steal notifications
  useEffect(() => {
    const resourceIcons = { brick: '🧱', lumber: '🪵', wool: '🐑', grain: '🌾', ore: '⛏️' };
    
    const handleStealResult = ({ type, resource, otherPlayer }) => {
      const icon = resourceIcons[resource] || resource;
      if (type === 'stole') {
        addNotification(`🥷 Você roubou ${icon} ${nomeRecurso(resource)} de ${otherPlayer}!`);
      } else {
        addNotification(`😢 ${otherPlayer} roubou ${icon} ${nomeRecurso(resource)} de você!`);
      }
    };
    
    socket.on('stealResult', handleStealResult);
    return () => socket.off('stealResult', handleStealResult);
  }, [socket, addNotification]);

  // Notify when a progress card is drawn from dice roll
  useEffect(() => {
    if (gameState?.lastDrawnProgressCards) {
      const myCard = gameState.lastDrawnProgressCards.find(c => c.playerId === playerId);
      if (myCard) {
        const icon = myCard.track === 'science' ? '📗' : myCard.track === 'politics' ? '📘' : '📒';
        addNotification(`${icon} Você sacou uma carta de progresso de ${nomeTrilha(myCard.track)}!`);
      }
    }
  }, [gameState?.diceRoll]);

  // Listen for special building phase events (5-8 player extension)
  useEffect(() => {
    const handleSpecialBuildStarted = ({ currentBuilder }) => {
      if (currentBuilder === playerId) {
        addNotification('🏗️ Fase de Construção Especial - Sua vez de construir!');
      }
    };
    
    const handleSpecialBuildNext = ({ currentBuilder }) => {
      if (currentBuilder === playerId) {
        addNotification('🏗️ Sua vez na Fase de Construção Especial!');
      }
    };
    
    const handleSpecialBuildEnded = () => {
      addNotification('Fase de Construção Especial encerrada');
    };
    
    socket.on('specialBuildingPhaseStarted', handleSpecialBuildStarted);
    socket.on('specialBuildNext', handleSpecialBuildNext);
    socket.on('specialBuildingPhaseEnded', handleSpecialBuildEnded);
    
    return () => {
      socket.off('specialBuildingPhaseStarted', handleSpecialBuildStarted);
      socket.off('specialBuildNext', handleSpecialBuildNext);
      socket.off('specialBuildingPhaseEnded', handleSpecialBuildEnded);
    };
  }, [socket, playerId, addNotification]);

  // Track new chat messages for notification dot
  useEffect(() => {
    if (chatMessages.length > lastMessageCount) {
      // Only increment unread if chat is closed and message is from another player
      if (!showChat) {
        const newMessages = chatMessages.slice(lastMessageCount);
        const otherPlayerMessages = newMessages.filter(msg => msg.playerId !== playerId);
        if (otherPlayerMessages.length > 0) {
          setUnreadMessages(prev => prev + otherPlayerMessages.length);
        }
      }
      setLastMessageCount(chatMessages.length);
    }
  }, [chatMessages, lastMessageCount, showChat, playerId]);

  // Reset unread count when chat is opened
  useEffect(() => {
    if (showChat) {
      setUnreadMessages(0);
    }
  }, [showChat]);

  // Auto-open trade modal when there's a pending trade from another player
  useEffect(() => {
    const tradeOffer = gameState.tradeOffer;
    const isTradeFromMe = tradeOffer?.from === gameState.myIndex;
    
    // Create a unique ID for this trade to track if we've already shown it
    const tradeId = tradeOffer ? `${tradeOffer.from}-${JSON.stringify(tradeOffer.offer)}` : null;
    
    if (tradeOffer && !isTradeFromMe && tradeId !== lastTradeOfferId) {
      // New trade from another player - auto open the modal
      setShowTradeModal(true);
      setLastTradeOfferId(tradeId);
      setDismissedTradeId(null); // Reset dismissed state for new trade
      const traderName = gameState.players[tradeOffer.from]?.name || 'Um jogador';
      addNotification(`${traderName} quer trocar com você!`);
    } else if (!tradeOffer) {
      // Trade was cancelled or completed - clear all trade state
      setLastTradeOfferId(null);
      setDismissedTradeId(null);
    }
  }, [gameState.tradeOffer, gameState.myIndex, gameState.players, lastTradeOfferId, addNotification]);

  // Auto-select action during setup
  useEffect(() => {
    if (isSetup && isMyTurn) {
      // Use the authoritative setup marker: Cities & Knights begins with a city,
      // so counting settlements incorrectly hides the road placement step.
      const needsRoute = Boolean(gameState.setupSettlementKey);
      if (needsRoute) {
        setSelectedAction(current => current === 'ship' && gameState.isSeafarers ? current : 'road');
      } else {
        setSelectedAction('settlement');
      }
    }
  }, [isSetup, isMyTurn, gameState]);

  // Reset roll notification tracker when turn phase goes back to 'roll' (new turn)
  useEffect(() => {
    if (gameState.turnPhase === 'roll') {
      setLastNotifiedRoll(null);
    }
  }, [gameState.turnPhase]);

  // Handle dice roll notification (only for 7 - robber)
  useEffect(() => {
    if (gameState.diceRoll && gameState.turnPhase !== 'roll') {
      // Create unique key for this roll to prevent duplicate notifications
      const rollKey = `${gameState.diceRoll.dice1}-${gameState.diceRoll.dice2}-${gameState.currentPlayerIndex}`;
      
      // Only notify for 7 (robber) - regular rolls are shown in the dice display
      if (rollKey !== lastNotifiedRoll && gameState.diceRoll.total === 7) {
        const roller = gameState.players[gameState.currentPlayerIndex];
        addNotification(`⚠️ ${roller.name} tirou 7! Mova o ladrão.`);
        setLastNotifiedRoll(rollKey);
      } else if (rollKey !== lastNotifiedRoll) {
        setLastNotifiedRoll(rollKey);
      }
    }
  }, [gameState.diceRoll, gameState.turnPhase, gameState.currentPlayerIndex, gameState.players, lastNotifiedRoll, addNotification]);

  // Handle winner
  useEffect(() => {
    if (gameState.winner) {
      const winner = gameState.players.find(p => p.id === gameState.winner);
      addNotification(`🎉 ${winner.name} venceu o jogo!`);
    }
  }, [gameState.winner]);

  const handleRollDice = useCallback(() => {
    socket.emit('performAction', { action: { type: 'rollDice' } }, (response) => {
      if (!response.success) {
        addNotification(response.error);
      }
    });
  }, [socket, addNotification]);

  const handlePlaceSettlement = useCallback((vertexKey) => {
    socket.emit('performAction', { action: { type: 'placeSettlement', vertexKey, ...(isSetup ? { setup: true } : {}) } }, (response) => {
      if (response.success) {
        setLastPlacedSettlement(vertexKey);
        if (isSetup) {
          setSelectedAction('road');
        } else {
          setSelectedAction(null);
        }
      } else {
        addNotification(response.error);
      }
    });
  }, [socket, isSetup, addNotification]);

  const handlePlaceRoad = useCallback((edgeKey) => {
    socket.emit('performAction', { action: { type: 'placeRoad', edgeKey, ...(isSetup ? { setup: true } : {}),  } }, (response) => {
      if (response.success) {
        if (isSetup) {
          // Advance setup
          setLastPlacedSettlement(null);
        } else if (gameState.freeRoads > 1) {
          // Still have free roads from Road Building card
          setSelectedAction('road');
        } else {
          setSelectedAction(null);
        }
      } else {
        addNotification(response.error);
      }
    });
  }, [socket, isSetup, lastPlacedSettlement, gameState.freeRoads, addNotification]);

  const handlePlaceShip = useCallback((edgeKey) => {
    socket.emit('performAction',{action:{type:'placeShip',edgeKey,...(isSetup?{setup:true}:{})}},response=>{
      if(response.success){
        if(isSetup)setLastPlacedSettlement(null);
        setSelectedAction(null);
      } else addNotification(response.error);
    });
  },[socket,isSetup,addNotification]);
  const handleShipSelect = useCallback((edgeKey)=>{
    if (!selectedShipEdge) {
      const edge=gameState.edges[edgeKey];
      if(!edge?.ship || edge.owner!==gameState.myIndex) {
        addNotification('Selecione primeiro um dos seus barcos');
        return;
      }
      setSelectedShipEdge(edgeKey);
      addNotification('Agora clique em um trecho marítimo vazio para mover o barco');
      return;
    }
    if(selectedShipEdge===edgeKey){setSelectedShipEdge(null);return;}
    socket.emit('moveShip',{fromEdge:selectedShipEdge,toEdge:edgeKey},res=>{
      if(res.success){setSelectedShipEdge(null);setSelectedAction(null);}
      else addNotification(res.error);
    });
  },[socket,selectedShipEdge,gameState.edges,gameState.myIndex,addNotification]);

  const handleUpgradeToCity = useCallback((vertexKey) => {
    socket.emit('performAction', { action: { type: 'upgradeToCity', vertexKey } }, (response) => {
      if (response.success) {
        setSelectedAction(null);
      } else {
        addNotification(response.error);
      }
    });
  }, [socket, addNotification]);

  const handleHexClick = useCallback((hexKey) => {
    if (gameState.turnPhase === 'robber' && isMyTurn) {
      const movingPirate=gameState.isSeafarers && gameState.hexes[hexKey]?.terrain==='sea';
      if (hexKey === (movingPirate ? gameState.pirate : gameState.robber)) {
        addNotification('É preciso mover o ladrão para outro hexágono');
        return;
      }
      
      // Get players on this hex
      socket.emit('getPlayersOnHex', { hexKey }, (response) => {
        if (response.success && response.players.length > 0) {
          setPendingRobberHex(hexKey);
          setPlayersOnHex(response.players);
        } else {
          // No players to steal from, just move
          socket.emit('performAction', { action: { type: movingPirate ? 'movePirate' : 'moveRobber', hexKey, stealFromPlayerId: null } }, (res) => {
            if (!res.success) {
              addNotification(res.error);
            }
          });
        }
      });
    }
  }, [gameState.turnPhase, gameState.robber, isMyTurn, socket, addNotification]);

  const handleStealFromPlayer = useCallback((stealPlayerId) => {
    socket.emit('performAction', { action: { type: gameState.isSeafarers && gameState.hexes[pendingRobberHex]?.terrain==='sea' ? 'movePirate' : 'moveRobber', hexKey: pendingRobberHex, stealFromPlayerId: stealPlayerId } }, (response) => {
      if (response.success) {
        setPendingRobberHex(null);
        setPlayersOnHex([]);
      } else {
        addNotification(response.error);
      }
    });
  }, [socket, pendingRobberHex, addNotification]);

  const handleEndTurn = useCallback(() => {
    socket.emit('performAction', { action: { type: 'endTurn' } }, (response) => {
      if (!response.success) {
        addNotification(response.error);
      }
    });
  }, [socket, addNotification]);

  const handleBuyDevCard = useCallback(() => {
    socket.emit('performAction', { action: { type: 'buyDevCard' } }, (response) => {
      if (response.success) {
        setRevealedCard(response.card);
      } else {
        addNotification(response.error);
      }
    });
  }, [socket, addNotification]);

  const handleBuyCityImprovement = useCallback((track) => {
    socket.emit('buyCityImprovement', { track }, (response) => {
      if (response.success) {
        addNotification(`Melhoria de ${nomeTrilha(track)} aprimorada!`);
      } else {
        addNotification(response.error);
      }
    });
  }, [socket, addNotification]);
  
  const handleRecruitKnight = useCallback(() => {
    socket.emit('recruitKnight', (response) => {
      if (!response.success) addNotification(response.error);
    });
  }, [socket, addNotification]);

  const handleActivateKnight = useCallback((level) => {
    socket.emit('activateKnight', { level }, (response) => {
      if (!response.success) addNotification(response.error);
    });
  }, [socket, addNotification]);

  const handleUpgradeKnight = useCallback((fromLevel) => {
    socket.emit('upgradeKnight', { fromLevel }, (response) => {
      if (!response.success) addNotification(response.error);
    });
  }, [socket, addNotification]);

  const handleAddBot = useCallback(() => {
    if (!socket?.connected) {
      addNotification('Sem conexão com o servidor. Verifique se o backend está online.');
      return;
    }
    socket.timeout(5000).emit('addBot', (error, response) => {
      if (error) {
        addNotification('O servidor não respondeu ao pedido de adicionar bot. Verifique se o backend foi atualizado.');
      } else if (!response?.success) {
        addNotification(response?.error || 'Não foi possível adicionar o bot.');
      }
    });
  }, [socket, addNotification]);

  const handleRemoveBot = useCallback(() => {
    if (!socket?.connected) {
      addNotification('Sem conexão com o servidor.');
      return;
    }
    socket.timeout(5000).emit('removeBot', (error, response) => {
      if (error) {
        addNotification('O servidor não respondeu ao pedido de remover bot.');
      } else if (!response?.success) {
        addNotification(response?.error || 'Não foi possível remover o bot.');
      }
    });
  }, [socket, addNotification]);

  const handleKickPlayer = useCallback((targetPlayerId, targetPlayerName) => {
    if (!socket?.connected) {
      addNotification('Sem conexão com o servidor.');
      return;
    }
    if (!window.confirm(`Tem certeza que deseja expulsar ${targetPlayerName} da sala?`)) return;
    socket.timeout(5000).emit('kickPlayer', { targetPlayerId }, (error, response) => {
      if (error) {
        addNotification('O servidor não respondeu ao pedido de expulsão.');
      } else if (!response?.success) {
        addNotification(response?.error || 'Não foi possível expulsar o jogador.');
      } else {
        addNotification(`${response.playerName || targetPlayerName} foi removido da sala.`);
      }
    });
  }, [socket, addNotification]);

  const handleStartGame = useCallback(() => {
    socket.emit('startGame', (response) => {
      if (!response.success) {
        addNotification(response.error);
      }
    });
  }, [socket, addNotification]);

  const handleShuffleBoard = useCallback(() => {
    socket.emit('shuffleBoard', (response) => {
      if (response.success) {
        addNotification('Tabuleiro embaralhado!');
      } else {
        addNotification(response.error);
      }
    });
  }, [socket, addNotification]);

  const handleSendChat = useCallback((message) => {
    socket.emit('chatMessage', { message });
  }, [socket]);

  const getStatusMessage = () => {
    const maxPlayers = gameState.maxPlayers || 4;
    if (gameState.phase === 'waiting') {
      const modeText = gameState.isExtended ? '(Modo 5-8 Jogadores)' : '';
      return `Prévia do Tabuleiro ${modeText} - Aguardando jogadores... (${gameState.players.length}/${maxPlayers})`;
    }
    if (gameState.phase === 'finished') {
      const winner = gameState.players.find(p => p.id === gameState.winner);
      return `🎉 ${winner.name} venceu!`;
    }
    if (needsToDiscard) {
      const discardInfo = gameState.discardingPlayers.find(
        d => d.playerIndex === gameState.myIndex
      );
      return `Descarte ${discardInfo.cardsToDiscard} cartas`;
    }
    if (isSetup) {
      return isMyTurn 
        ? `Posicione sua ${gameState.setupPhase === 0 ? 'primeira' : 'segunda'} aldeia e estrada`
        : `${currentPlayer?.name} está posicionando...`;
    }
    // Special Building Phase (5-8 player extension)
    if (isSpecialBuildPhase) {
      if (isMySpecialBuild) {
        return '🏗️ Fase de Construção Especial - Construa ou compre cartas e depois passe a vez';
      }
      const specialBuilder = gameState.players[gameState.specialBuildIndex];
      return `🏗️ Fase de Construção Especial - vez de ${specialBuilder?.name} construir`;
    }
    if (!isMyTurn) {
      return `Vez de ${currentPlayer?.name}`;
    }
    switch (gameState.turnPhase) {
      case 'roll': return 'Role os dados';
      case 'robber': return 'Mova o ladrão';
      case 'discard': return 'Aguardando os jogadores descartarem';
      case 'main': return 'Construa, troque ou encerre o turno';
      default: return '';
    }
  };
  
  // Handler to end special building phase turn
  const handleEndSpecialBuild = useCallback(() => {
    socket.emit('endSpecialBuild', (response) => {
      if (!response.success) {
        addNotification(response.error);
      }
    });
  }, [socket, addNotification]);

  const handleColorChange = useCallback((color) => {
    socket.emit('changeColor', { color }, (response) => {
      if (!response.success) {
        addNotification(response.error);
      }
    });
  }, [socket, addNotification]);

  return (
    <>
    <div className={`game-board ${mobilePanel ? `mobile-panel-${mobilePanel}` : ""}`}>
      {/* Header */}
      <div className="game-header">
        <div className="game-code-display">
          <span className="label">Código da Partida:</span>
          <span className="code">{gameCode}</span>
        </div>
        
        <div className="turn-indicator">
          {currentPlayer ? (
            <div 
              className="current-player-badge"
              style={{ backgroundColor: currentPlayer.color }}
            >
              {currentPlayer.name}
            </div>
          ) : (
            <div className="current-player-badge waiting-badge">
              Sala de Espera
            </div>
          )}
          <span className="status-message">{getStatusMessage()}</span>
        </div>

        <div className="sound-controls">
          <button type="button" className="sound-toggle" onClick={() => {
            setSoundEnabled(value => !value);
          }} title={soundEnabled ? 'Desativar efeitos sonoros' : 'Ativar efeitos sonoros'}
            aria-pressed={soundEnabled}>
            {soundEnabled ? '🔊' : '🔇'} Sons
          </button>
          <details className="sound-options">
            <summary title="Volume e prévia dos sons">⚙️</summary>
            <div className="sound-settings">
              <label htmlFor="catan-sound-volume">Volume: {Math.round(soundVolume * 100)}%</label>
              <input id="catan-sound-volume" type="range" min="0" max="1" step="0.05"
                value={soundVolume} onChange={event => setSoundVolume(Number(event.target.value))} />
              <div className="sound-preview">
                {[
                  ['dice','🎲 Dados'],['sail','🔔 Partida'],['seven','7️⃣ Sete'],
                  ['milestone','🏆 Marco'],['victory','🎉 Vitória']
                ].map(([type, label]) => (
                  <button key={type} type="button" onClick={() => previewSound(type)}>{label}</button>
                ))}
              </div>
            </div>
          </details>
        </div>
        <button className="leave-btn" onClick={onLeaveGame}>
          Sair da Partida
        </button>
      </div>

      <div className="mobile-resource-hud" aria-label="Seus recursos">
        {[
          ['lumber','🪵'],['brick','🧱'],['wool','🐑'],['grain','🌾'],['ore','⛏️']
        ].map(([key,icon])=>(
          <span key={key} title={nomeRecurso(key)}>{icon}<strong>{myPlayer?.resources?.[key] ?? 0}</strong></span>
        ))}
        {gameState.isCitiesAndKnights && [
          ['paper','📖'],['coin','🪙'],['cloth','🧵']
        ].map(([key,icon])=>(
          <span key={key}>{icon}<strong>{myPlayer?.commodities?.[key] ?? 0}</strong></span>
        ))}
      </div>
      <nav className="mobile-game-nav" aria-label="Painéis do jogo no celular">
        <button type="button" className={mobilePanel === null && !mobileInfoMode ? 'active' : ''} onClick={() => {setMobilePanel(null);setMobileInfoMode(false);}}>🗺️ Mapa</button>
        <button type="button" className={mobilePanel === 'actions' ? 'active' : ''} aria-expanded={mobilePanel === 'actions'} onClick={() => setMobilePanel(v=>v==='actions'?null:'actions')}>⚒️ Ações</button>
        <button type="button" className={mobilePanel === 'players' ? 'active' : ''} aria-expanded={mobilePanel === 'players'} onClick={() => setMobilePanel(v=>v==='players'?null:'players')}>👥 Jogadores</button>
        <button type="button" className={mobilePanel === 'chat' ? 'active' : ''} aria-expanded={mobilePanel === 'chat'} onClick={() => {setShowChat(true);setMobilePanel(v=>v==='chat'?null:'chat');}}>💬 Chat{unreadMessages>0?' ('+unreadMessages+')':''}</button>
        <button type="button" className={mobileInfoMode ? 'active' : ''} aria-pressed={mobileInfoMode} onClick={() => {setMobilePanel(null);setMobileInfoMode(v=>!v);}}>ℹ️ Info</button>
      </nav>
      <div className="mobile-action-status">
        <span>{selectedAction ? `🎯 ${({road:'Estrada',settlement:'Aldeia',city:'Cidade',ship:'Barco',moveShip:'Mover barco'})[selectedAction] || selectedAction}: toque no tabuleiro` : (isMyTurn ? 'Sua vez — selecione uma ação' : 'Acompanhe a partida no mapa')}</span>
        <span>📜 {myPlayer?.developmentCards?.length || 0}</span>
        <button type="button" onClick={()=>{setMobilePanel('actions');setMobileInfoMode(false);}}>⚒️ Construir</button>
      </div>
      {mobilePanel && <button type="button" className="mobile-panel-backdrop" aria-label="Fechar painel" onClick={()=>setMobilePanel(null)} />}
      {/* Main game area */}
      <div className="game-main">
        {/* Center - Board */}
        <div className="board-container">
          {gameState.isSeafarers && isSetup && isMyTurn && gameState.setupSettlementKey && (
            <div className="seafarers-setup-choice" role="group" aria-label="Escolha rota inicial">
              <span>Rota inicial:</span>
              <button type="button" className={selectedAction==='road'?'active':''}
                onClick={()=>setSelectedAction('road')}>🛤️ Estrada</button>
              <button type="button" className={selectedAction==='ship'?'active':''}
                onClick={()=>setSelectedAction('ship')}>⛵ Barco</button>
            </div>
          )}
          <HexBoard 
            hexes={gameState.hexes}
            vertices={gameState.vertices}
            edges={gameState.edges}
            robber={gameState.robber}
            pirate={gameState.pirate}
            isSeafarers={gameState.isSeafarers}
            players={gameState.players}
            ports={gameState.ports || []}
            selectedAction={selectedAction}
            isMyTurn={isMyTurn}
            canBuildNow={canBuildNow}
            myIndex={gameState.myIndex}
            gamePhase={gameState.phase}
            turnPhase={gameState.turnPhase}
            onPlaceSettlement={handlePlaceSettlement}
            onPlaceRoad={handlePlaceRoad}
            onPlaceShip={handlePlaceShip}
            onShipSelect={handleShipSelect}
            onUpgradeToCity={handleUpgradeToCity}
            onHexClick={handleHexClick}
            onHexRightClick={showHexInfo}
            mobileInfoMode={mobileInfoMode}
            lastPlacedSettlement={lastPlacedSettlement}
            freeRoads={gameState.freeRoads}
            legalActions={gameState.legalActions || []}
            knightPieces={gameState.knightPieces || {}}
            selectedKnight={selectedKnight}
            onKnightSelect={unitId=>{
              const piece=gameState.knightPieces?.[unitId];
              if(piece?.owner===gameState.myIndex && piece.active && isMyTurn)
                setSelectedKnight(current=>current===unitId?null:unitId);
            }}
            onKnightDestination={targetKey=>{
              if(!selectedKnight)return;
              socket.emit('relocateKnight',{unitId:selectedKnight,targetKey},response=>{
                addNotification(response?.success?'Cavaleiro movimentado':response?.error||'Movimento inválido');
                if(response?.success)setSelectedKnight(null);
              });
            }}
          />
          
          {/* Dice display - auto-hides after 5 seconds */}
          {showDice && gameState.diceRoll && (
            <DiceDisplay 
              roll={gameState.diceRoll} 
              onRightClick={(e, key, extra) => showInfo(e, key, extra)}
            />
          )}
        </div>

        {/* Right sidebar - Actions */}
        <div className="sidebar right-sidebar" id="mobile-information-panel">
          <section className="activity-feed" aria-label="Acontecimentos da partida">
            <div className="activity-feed-title">📜 Acontecimentos</div>
            <div className="activity-feed-items">
              {(gameState.eventLog || []).slice().reverse().map(event => (
                <div className="activity-feed-item" key={event.id}>
                  <time>{new Date(event.at).toLocaleTimeString('pt-BR', {hour:'2-digit',minute:'2-digit'})}</time>
                  <span>{event.message}</span>
                </div>
              ))}
              {!gameState.eventLog?.length && <div className="activity-feed-empty">As jogadas aparecerão aqui.</div>}
            </div>
          </section>
          {showChat && (
            <div className="embedded-chat">
              <Chat messages={chatMessages} onSend={handleSendChat} onClose={() => setShowChat(false)} />
            </div>
          )}
          <button
            className="chat-toggle"
            onClick={() => setShowChat(!showChat)}
          >
            💬 Chat
            {unreadMessages > 0 && (
              <span className="chat-notification-dot">{unreadMessages}</span>
            )}
          </button>
                  {/* Left sidebar - Players */}
        <div className="roster-panel" id="mobile-players-panel">
          <div className="bank-summary">
            <div className="bank-title">🏛️ Banco <small>Cartas disponíveis</small></div>
            <div className="bank-resources">
              {['lumber','brick','wool','grain','ore'].map(key => (
                <div className="bank-resource" data-bank-resource={key} key={key}><CardArt type={key} count={gameState.bankResources?.[key] ?? '—'} className="small" /></div>
              ))}
              <div className="bank-resource" data-bank-resource="development"><CardArt type="development" count={gameState.devCardDeck} className="small" /></div>
            </div>
          </div>
          <h3 className="roster-players-heading">Jogadores</h3>
          {gameState.players.map((player, idx) => (
            <div key={player.id} data-player-target={player.id} className="player-roster-target">
            <PlayerPanel 
              key={player.id}
              player={player}
              isCurrentTurn={idx === gameState.currentPlayerIndex}
              isMe={idx === gameState.myIndex}
              longestRoad={gameState.longestRoadPlayer === idx}
              largestArmy={gameState.largestArmyPlayer === idx}
              gameOver={gameState.phase === 'finished'}
              isCitiesAndKnights={gameState.isCitiesAndKnights}
              compact
              onRightClick={(e, key, extra) => {
                if (extra) {
                  // Custom info passed
                  e.preventDefault();
                  showInfo(e, key, extra);
                } else {
                  showInfo(e, key);
                }
              }}
            />
            {isWaiting && (
              <div className="player-lobby-actions">
                <span className={`player-connection-status ${player.connected === false ? 'offline' : 'online'}`}>
                  {player.isBot ? '🤖 Bot' : player.connected === false ? '● Offline' : '● Online'}
                </span>
                {isHost && idx > 0 && !player.isBot && (
                  <button type="button" className="kick-player-btn" onClick={() => handleKickPlayer(player.id, player.name)}>
                    Expulsar
                  </button>
                )}
              </div>
            )}
            </div>
          ))}
          
          {isWaiting && (
            <div className="waiting-controls">
              <details className="color-selector">
                <summary className="color-selector-summary">
                  <span>🎨 Escolher cor</span>
                  <span className="color-selector-current" style={{ backgroundColor: myPlayer.color }} aria-hidden="true" />
                  <span className="color-selector-current-name">{AVAILABLE_COLORS.find(c => c.value === myPlayer.color)?.label || 'Atual'}</span>
                </summary>
                <div className="color-selector-content">
                  <p>As cores com <strong>✕</strong> já estão em uso.</p>
                  <div className="color-selector-grid">
                    {AVAILABLE_COLORS.map(c => {
                      const owner = gameState.players.find(p => p.color === c.value && p.id !== myPlayer.id);
                      const selected = myPlayer.color === c.value;
                      return (
                        <button
                          type="button"
                          key={c.value}
                          className={`color-swatch-option ${selected ? 'is-selected' : ''} ${owner ? 'is-taken' : ''}`}
                          disabled={Boolean(owner)}
                          title={owner ? `${c.label} — usada por ${owner.name}` : selected ? `${c.label} — sua cor` : `Escolher ${c.label}`}
                          aria-label={owner ? `${c.label} indisponível, usada por ${owner.name}` : selected ? `${c.label}, selecionada` : `Escolher ${c.label}`}
                          aria-pressed={selected}
                          onClick={() => handleColorChange(c.value)}
                        >
                          <span className="color-swatch-dot" style={{ backgroundColor: c.value }}>
                            {owner && <span className="color-swatch-x" aria-hidden="true">✕</span>}
                            {selected && <span className="color-swatch-check" aria-hidden="true">✓</span>}
                          </span>
                          <span className="color-swatch-name">{c.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </details>

              {isHost && (
                <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                  <button type="button" className="shuffle-btn" onClick={handleAddBot} disabled={gameState.players.length >= (gameState.maxPlayers || 4)}>🤖 Adicionar bot</button>
                  <button type="button" className="shuffle-btn" onClick={handleRemoveBot} disabled={!gameState.players.some(p => p.isBot)}>Remover bot</button>
                </div>
              )}
              {isHost && gameState.isSeafarers && gameState.players.length<2 && (
                <p className="waiting-text">⛵ Navegantes precisa de ao menos 2 participantes (humanos ou bots).</p>
              )}
              {isHost && (
                <>
                  <button 
                    className="shuffle-btn"
                    onClick={handleShuffleBoard}
                    disabled={gameState.mapType === 'standard'} // Can't shuffle standard beginner map
                  >
                    🔀 Embaralhar Tabuleiro
                  </button>
                  <button 
                    className="start-game-btn"
                    onClick={handleStartGame}
                    disabled={gameState.players.length < 2}
                  >
                    ▶️ Iniciar Partida ({gameState.players.length}/{gameState.maxPlayers || 4})
                  </button>
                </>
              )}
              {!isHost && (
                <p className="waiting-text">Aguardando o anfitrião iniciar...</p>
              )}
            </div>
          )}
        </div>


        </div>
      </div>

      {cardFlight?.map(flight => (
        <div key={flight.id} className="card-flight-real" aria-hidden="true" style={{
          left:flight.x, top:flight.y,
          '--flight-x':flight.dx+'px', '--flight-y':flight.dy+'px'
        }}>
          <CardArt type={flight.type} count={flight.amount} />
        </div>
      ))}
      <div className="command-dock" id="mobile-action-panel">
        <div className="construction-costs-container">
          <button type="button" className="costs-toggle" onClick={() => setShowBuildCosts(open => !open)} aria-expanded={showBuildCosts}>
            📖 Custos {showBuildCosts ? '▴' : '▾'}
          </button>
          {showBuildCosts && <ConstructionCosts onClose={() => setShowBuildCosts(false)} isSeafarers={gameState.isSeafarers} isCitiesAndKnights={gameState.isCitiesAndKnights} />}
        </div>
        <div className="turn-clock-dock">
          <span className="turn-clock-player" style={{borderColor:currentPlayer?.color || '#b99448'}}>{currentPlayer ? currentPlayer.name : 'Sala de espera'}</span>
          <strong className={remainingSeconds !== null && remainingSeconds <= 20 ? 'clock-urgent' : ''}>⏱️ {clockLabel}</strong>
        </div>
        <div className="command-actions">          {gameState.phase === 'playing' && (
            <>
              <ActionPanel 
                isMyTurn={isMyTurn}
                turnPhase={gameState.turnPhase}
                selectedAction={selectedAction}
                setSelectedAction={action => {
                  setSelectedAction(action);
                  if (action) setMobilePanel(null);
                }}
                onRollDice={handleRollDice}
                onEndTurn={handleEndTurn}
                onBuyDevCard={handleBuyDevCard}
                onOpenTrade={() => setShowTradeModal(true)}
                onOpenDevCards={() => setShowDevCardModal(true)}
                onBuyCityImprovement={handleBuyCityImprovement}
                onBuildCityWall={() => socket.emit('buildCityWall',response => {
                  addNotification(response?.success?'Muralha construída!':response?.error||'Não foi possível construir muralha');
                })}
                onRecruitKnight={handleRecruitKnight}
                onActivateKnight={handleActivateKnight}
                onUpgradeKnight={handleUpgradeKnight}
                isCitiesAndKnights={gameState.isCitiesAndKnights}
                isSeafarers={gameState.isSeafarers}
                shipSelected={!!selectedShipEdge}
                player={myPlayer}
                freeRoads={gameState.freeRoads}
                yearOfPlentyPicks={gameState.yearOfPlentyPicks}
                devCardsLeft={gameState.devCardDeck}
                isSpecialBuildPhase={isSpecialBuildPhase}
                isMySpecialBuild={isMySpecialBuild}
              />
            </>
          )}
          
</div>
        {/* Bottom - My Resources */}
        <div className="my-resources-bar" data-hand-target>
        <ResourceCards 
          resources={myPlayer.resources} 
          minimal
          onRightClick={(e, resourceKey) => showInfo(e, resourceKey)}
        />
        
        <div className="dev-cards-summary" onClick={() => setShowDevCardModal(true)}>
          <span className="label">Cartas de Desenvolvimento:</span>
          <span className="count">{myPlayer.developmentCards?.length || 0}</span>
          {myPlayer.newDevCards?.length > 0 && (
            <span className="new-badge">+{myPlayer.newDevCards.length} nova(s)</span>
          )}
        </div>
      </div>

      </div>

      {gameState.isSeafarers && gameState.turnPhase==='goldPick' &&
        (gameState.pendingGoldPicks?.[gameState.myIndex]||0)>0 && (
        <div className="seafarers-gold-overlay" role="dialog" aria-label="Escolher recursos do ouro">
          <div className="seafarers-gold-box">
            <h3>✨ Filão de ouro!</h3>
            <p>Escolha {(gameState.pendingGoldPicks?.[gameState.myIndex]||0)} recurso(s) do banco.</p>
            <div className="seafarers-gold-options">
              {[
                ['lumber','🪵 Madeira'],['brick','🧱 Tijolo'],['wool','🐑 Lã'],
                ['grain','🌾 Trigo'],['ore','⛏️ Minério']
              ].map(([resource,label])=>(
                <button type="button" key={resource}
                  disabled={(gameState.bankResources?.[resource]||0)<1}
                  onClick={()=>socket.emit('performAction',{action:{type:'pickGoldResource',resource}},res=>{
                    if(!res.success)addNotification(res.error);
                  })}>{label}</button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Robber Phase Banner - shows when player needs to move the robber */}
      {gameState.turnPhase === 'robber' && isMyTurn && (
        <div className="robber-notification-banner">
          <span className="robber-icon">🥷</span>
          <span className="robber-text">
            <strong>{gameState.isSeafarers ? 'Mova o ladrão ou o pirata!' : 'Mova o Ladrão!'}</strong> {gameState.isSeafarers ? 'Clique na terra para mover o ladrão ou no mar para mover o pirata.' : 'Clique em um hexágono para colocar o ladrão nele.'}
          </span>
        </div>
      )}

      {/* Discard Phase Banner - shows when waiting for others to discard */}
      {gameState.turnPhase === 'discard' && isMyTurn && (
        <div className="discard-notification-banner">
          <span className="discard-icon">⏳</span>
          <span className="discard-text">
            Aguardando os jogadores descartarem cartas...
          </span>
        </div>
      )}

      {/* Special Building Phase Banner (5-8 player extension) */}
      {isMySpecialBuild && (
        <div className="special-build-banner">
          <span className="special-build-icon">🏗️</span>
          <span className="special-build-text">
            <strong>Fase de Construção Especial!</strong> Você pode construir e trocar com o banco ou seus portos. Trocas com jogadores e lançamento de dados não são permitidos.
          </span>
          <button className="special-build-done-btn" onClick={handleEndSpecialBuild}>
            Terminar Construção
          </button>
        </div>
      )}
      
      {/* Cidades e Cavaleiros: cartas de progresso e metrópoles */}
      {gameState.isCitiesAndKnights && gameState.phase === 'playing' && (
        <div className="ck-progress-dock" style={{padding:'12px',margin:'8px 0',border:'1px solid #b58a47',borderRadius:8,background:'#251b14',color:'#fff4df'}}>
          <strong>🏰 Progresso e Metrópoles</strong>
          <div style={{fontSize:12,margin:'6px 0'}}>Suas melhorias: Ciência {myPlayer?.cityImprovements?.science || 0} · Política {myPlayer?.cityImprovements?.politics || 0} · Comércio {myPlayer?.cityImprovements?.trade || 0}</div>
          <div style={{fontSize:12,marginBottom:8}}>Metrópoles conquistadas: {(myPlayer?.metropolisTracks || []).join(', ') || 'nenhuma'}</div>
          <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
            {Object.entries(myPlayer?.progressCards || {}).flatMap(([track,cards]) =>
              (Array.isArray(cards)?cards:[]).map((cardType,i)=>(
                <button key={track+'-'+i} type="button"
                  disabled={!isMyTurn || gameState.turnPhase!=='main'}
                  style={{background:'#e3bd72',border:'1px solid #74501f',borderRadius:5,padding:'7px',color:'#21170d'}}
                  onClick={()=>{
                    const resource = cardType==='commercialMonopoly' ? window.prompt('Recurso a monopolizar (brick, lumber, wool, grain, ore):','ore') : null;
                    if(cardType==='commercialMonopoly' && !['brick','lumber','wool','grain','ore'].includes(resource)) return;
                    socket.emit('playProgressCard',{track,cardType,params:resource?{resource}:{}},response=>{
                      addNotification(response?.success?'Carta utilizada!':response?.error||'Não foi possível jogar a carta.');
                    });
                  }}>
                  {track==='science'?'📗':track==='politics'?'📘':'📒'} {({
                    constitution:'Constituição',engineer:'Engenheiro',inventor:'Inventor',
                    commercialMonopoly:'Monopólio',irrigation:'Irrigação',mining:'Mineração',
                    diplomat:'Diplomata',saboteur:'Sabotagem',
                    masterMerchant:'Mestre Mercador',tradeFair:'Feira Comercial'
                  })[cardType] || cardType}
                </button>
              ))
            )}
          </div>
        </div>
      )}
      {gameState.isCitiesAndKnights && selectedKnight && (
        <button type="button" onClick={()=>setSelectedKnight(null)} style={{background:'#fff3d4',color:'#312319',padding:9,borderRadius:6}}>
          Cancelar movimento de cavaleiro
        </button>
      )}
      {/* Barbarian Tracker Banner */}
      {gameState.isCitiesAndKnights && (
        <div className="barbarian-tracker-banner">
          <span className="barbarian-icon">🏴‍☠️</span>
          <span className="barbarian-text">
            <strong>Frota Bárbara:</strong> {gameState.barbarianPosition}/7 casas até o ataque
          </span>
        </div>
      )}
      
      {/* Barbarian Attack Result Modal */}
      {gameState.lastBarbarianResult && !dismissedBarbarianResult && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ textAlign: 'center', zIndex: 1000, pointerEvents: 'auto' }}>
            <h2 style={{ color: gameState.lastBarbarianResult.won ? '#4caf50' : '#f44336' }}>
              {gameState.lastBarbarianResult.won ? '🛡️ Catan Defendida!' : '🔥 Os Bárbaros Saquearam!'}
            </h2>
            <p style={{ margin: '20px 0', fontSize: '1.2rem' }}>
              Força dos Bárbaros: <strong>{gameState.lastBarbarianResult.barbarianStrength}</strong>
              <br/>
              Força dos Cavaleiros de Catan: <strong>{gameState.lastBarbarianResult.catanStrength}</strong>
            </p>
            <p style={{ marginBottom: '20px', color: '#ffd700' }}>
              {gameState.lastBarbarianResult.details}
            </p>
            <button className="primary-btn" onClick={() => setDismissedBarbarianResult(true)}>Fechar</button>
          </div>
        </div>
      )}

      {/* Trade Notification Banner - shows when there's a pending trade from another player */}
      {gameState.tradeOffer && 
       gameState.tradeOffer.from !== gameState.myIndex && 
       !showTradeModal && 
       dismissedTradeId !== lastTradeOfferId && (
        <div className="trade-notification-banner">
          <span className="trade-icon">🤝</span>
          <span className="trade-text" onClick={() => setShowTradeModal(true)}>
            <strong>{gameState.players[gameState.tradeOffer.from]?.name}</strong> quer trocar com você!
          </span>
          <button className="view-trade-btn" onClick={() => setShowTradeModal(true)}>Ver Troca</button>
          <button 
            className="dismiss-trade-btn" 
            onClick={(e) => {
              e.stopPropagation();
              setDismissedTradeId(lastTradeOfferId);
            }}
            title="Dispensar aviso"
          >
            ✕
          </button>
        </div>
      )}

      {/* Modals */}
      {showTradeModal && (
        <TradeModal 
          socket={socket}
          gameState={gameState}
          myPlayer={myPlayer}
          isMyTurn={isMyTurn}
          onClose={() => setShowTradeModal(false)}
          addNotification={addNotification}
        />
      )}

      {showDevCardModal && (
        <DevCardModal 
          socket={socket}
          myPlayer={myPlayer}
          isMyTurn={isMyTurn}
          turnPhase={gameState.turnPhase}
          yearOfPlentyPicks={gameState.yearOfPlentyPicks}
          isCitiesAndKnights={gameState.isCitiesAndKnights}
          onClose={() => setShowDevCardModal(false)}
          addNotification={addNotification}
        />
      )}

      {revealedCard && (
        <CardReveal 
          cardType={revealedCard}
          onClose={() => setRevealedCard(null)}
        />
      )}

      {needsToDiscard && (
        <DiscardModal 
          socket={socket}
          player={myPlayer}
          cardsToDiscard={
            gameState.discardingPlayers.find(d => d.playerIndex === gameState.myIndex)?.cardsToDiscard
          }
          addNotification={addNotification}
          secondsLeft={remainingSeconds}
        />
      )}

      {/* Steal selection modal */}
      {pendingRobberHex && playersOnHex.length > 0 && (
        <div className="modal-overlay">
          <div className="steal-modal">
            <h3>Roubar de quem?</h3>
            <div className="steal-options">
              {playersOnHex.map(p => (
                <button 
                  key={p.id}
                  className="steal-btn"
                  onClick={() => handleStealFromPlayer(p.id)}
                  disabled={!p.hasResources}
                >
                  {p.name}
                  {!p.hasResources && <span className="no-cards">(sem cartas)</span>}
                </button>
              ))}
            </div>
            {/* Show OK button if no players have cards to steal */}
            {playersOnHex.every(p => !p.hasResources) && (
              <button 
                className="steal-ok-btn"
                onClick={() => handleStealFromPlayer(null)}
              >
                OK
              </button>
            )}
          </div>
        </div>
      )}

      {/* Resource gain notification */}
      {resourceGainNotification && (
        <div className="resource-gain-popup">
          <div className="resource-gain-title">🎲 Tirou {resourceGainNotification.fromRoll}</div>
          <div className="resource-gain-content">
            Você recebeu: {resourceGainNotification.gainsList}
          </div>
        </div>
      )}

      {/* Info Popup for right-click help */}
      {infoPopup && (
        <InfoPopup 
          position={infoPopup.position}
          info={infoPopup.info}
          onClose={closeInfoPopup}
        />
      )}

      {/* Victory celebration with confetti */}
      {gameState.phase === 'finished' && gameState.winner && (
        <Confetti 
          winner={gameState.players.find(p => p.id === gameState.winner)}
          onBackToLobby={onLeaveGame}
        />
      )}
    </div>
    </>
  );
}

export default GameBoard;

