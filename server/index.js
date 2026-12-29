const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const { BOT_PROFILES, generateBotAnswers } = require('./botData');

const app = express();
app.use(cors());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

const GREEK_LETTERS = ['Α', 'Β', 'Γ', 'Δ', 'Ε', 'Ζ', 'Η', 'Θ', 'Ι', 'Κ', 'Λ', 'Μ', 'Ν', 'Ξ', 'Ο', 'Π', 'Ρ', 'Σ', 'Τ', 'Υ', 'Φ', 'Χ', 'Ψ', 'Ω'];

const DECKS = {
  classic: {
    name: '🏛️ Κλασικό',
    categories: ['Όνομα', 'Ζώο', 'Φυτό', 'Πράγμα', 'Επάγγελμα', 'Χώρα / Πόλη'],
  },
  greekPop: {
    name: '🇬🇷 Ελληνική Κουλτούρα',
    categories: ['Φαγητό / Γλυκό', 'Τραγουδιστής / Συγκρότημα', 'Ελληνική Σειρά / Ταινία', 'Νησί ή Πόλη', 'Ατάκα / Έκφραση', 'Ομάδα'],
  },
  party: {
    name: '🔥 Καφρίλα & Party',
    categories: ['Δικαιολογία για αργοπορία', 'Αιτία χωρισμού', 'Κάτι που βρίσκεις στο ψυγείο', 'Κακό δώρο', 'Υπερδύναμη', 'Ψέμα που λέμε όλοι'],
  },
};

const rooms = {};

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 6).toUpperCase();
}

function normalizeFirstLetter(word) {
  if (!word || !word.trim()) return '';
  return word.trim()[0].toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function calculateScores(room) {
  const categories = room.categories;
  const players = Object.values(room.players);

  players.forEach((p) => {
    p.roundPoints = {};
    categories.forEach((cat) => (p.roundPoints[cat] = 0));
  });

  categories.forEach((cat) => {
    const validEntries = [];

    players.forEach((p) => {
      const ans = (p.currentAnswers[cat] || '').trim();
      const key = `${p.id}_${cat}`;
      const isVetoed = room.vetoes[key] && room.vetoes[key].length > players.length / 2;

      if (!isVetoed && ans.length > 1 && normalizeFirstLetter(ans) === room.currentLetter) {
        validEntries.push({
          playerId: p.id,
          normalizedWord: ans.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
        });
      }
    });

    if (validEntries.length === 1) {
      room.players[validEntries[0].playerId].roundPoints[cat] = 20;
    } else if (validEntries.length > 1) {
      validEntries.forEach((entry) => {
        const duplicates = validEntries.filter((e) => e.normalizedWord === entry.normalizedWord).length;
        room.players[entry.playerId].roundPoints[cat] = duplicates > 1 ? 5 : 10;
      });
    }
  });
}

io.on('connection', (socket) => {
  socket.on('create_room', ({ nickname, deck, roundDuration, customCategories, botDifficulty }) => {
    const roomCode = generateRoomCode();
    const isCustom = deck === 'custom' && Array.isArray(customCategories) && customCategories.length > 0;
    const finalCategories = isCustom ? customCategories : DECKS[deck]?.categories || DECKS.classic.categories;
    const deckName = isCustom ? '✨ Custom Δωμάτιο' : DECKS[deck]?.name || '🏛️ Κλασικό';

    const players = {
      [socket.id]: {
        id: socket.id,
        nickname,
        isBot: false,
        score: 0,
        currentAnswers: {},
        roudnPoints: {},
      },
    };

    // Αν διάλεξε παιχνίδι με Bots, τα βάζουμε κατευθείαν στο δωμάτιο!
    if (botDifficulty && BOT_PROFILES[botDifficulty]) {
      BOT_PROFILES[botDifficulty].forEach((bot, idx) => {
        const botId = `bot_${idx}_${Date.now()}`;
        players[botId] = {
          id: botId,
          nickname: bot.name,
          isBot: true,
          difficulty: botDifficulty,
          stopDelayMin: bot.stopDelayMin,
          stopDelayMax: bot.stopDelayMax,
          score: 0,
          currentAnswers: {},
          roundPoints: {},
        };
      });
    }

    rooms[roomCode] = {
      code: roomCode,
      hostId: socket.id,
      deck: deck || 'classic',
      deckName,
      categories: finalCategories,
      roundDuration: Number(roundDuration) || 60,
      botDifficulty: botDifficulty || 'none',
      botTimeout: null,
      state: 'waiting',
      currentLetter: 'Α',
      usedLetters: [],
      vetoes: {},
      players,
    };

    socket.join(roomCode);
    socket.emit('room_joined', rooms[roomCode]);
  });

  socket.on('join_room', ({ roomCode, nickname }) => {
    const code = roomCode.toUpperCase().trim();
    const room = rooms[code];

    if (!room) {
      socket.emit('error_msg', 'Δεν βρέθηκε δωμάτιο με αυτόν τον κωδικό!');
      return;
    }
    if (room.state !== 'waiting') {
      socket.emit('error_msg', 'Το παιχνίδι έχει ήδη ξεκινήσει!');
      return;
    }
    if (Object.keys(room.players).length >= 12) {
      socket.emit('error_msg', 'Το δωμάτιο γέμισε (μέγιστο 12 παίκτες)!');
      return;
    }

    room.players[socket.id] = {
      id: socket.id,
      nickname,
      score: 0,
      currentAnswers: {},
      roundPoints: {},
    };

    socket.join(code);
    io.to(code).emit('room_updated', room);
    socket.emit('room_joined', room);
  });

  socket.on('start_round', ({ roomCode }) => {
    const room = rooms[roomCode];
    if (!room || room.hostId !== socket.id) return;

    const available = GREEK_LETTERS.filter((l) => !room.usedLetters.includes(l));
    const pool = available.length > 0 ? available : GREEK_LETTERS;
    const chosenLetter = pool[Math.floor(Math.random() * pool.length)];

    room.usedLetters.push(chosenLetter);
    room.currentLetter = chosenLetter;
    room.state = 'spinning';
    room.vetoes = {};

    Object.values(room.players).forEach((p) => {
      p.currentAnswers = {};
      p.roundPoints = {};
    });

    io.to(roomCode).emit('round_spinning', { letter: chosenLetter, room });

    setTimeout(() => {
      if (rooms[roomCode]) {
        const currentRoom = room[roomCode];
        currentRoom.state = 'playing';

        // Ετοιμάζουμε τις απαντήσεις των Bots για αυτό το γράμμα
        let fastestBotDelay = null;
        let fastestBotName = '';

        Object.values(currentRoom.players).forEach((p) => {
          if (p.isBot) {
            p.currentAnswers = generateBotAnswers(chosenLetter, currentRoom.categories, p.difficulty);
            // Υπολογίζουμε πότε θα πατήσει ΣΤΟΠ το bot (προσαρμοσμένο στον χρόνο γύρου)
            const ratio = currentRoom.roundDuration / 60;
            const minSec = Math.max(8, Math.floor(p.stopDelayMin * ratio));
            const maxSec = Math.max(12, Math.floor(p.stopDelayMax * ratio));
            const delayMs = (Math.floor(Math.random() * (maxSec - minSec + 1)) + minSec) * 1000;

            if (fastestBotDelay === null || delayMs < fastestBotDelay) {
              fastestBotDelay = delayMs;
              fastestBotName = p.nickname;
            }
          }
        });

        // Αν υπάρχουν Bots, βάζουμε χρονόμετρο για να πατήσουν ΣΤΟΠ!
        if (currentRoom.botTimeout) clearTimeout(currentRoom.botTimeout);
        if (fastestBotDelay !== null) {
          currentRoom.botTimeout = setTimeout(() => {
            if (rooms[roomCode] && rooms[roomCode].state === 'playing') {
              rooms[roomCode].state = 'voting';
              calculateScores(rooms[roomCode]);
              io.to(roomCode).emit('round_stopped', {
                stoppedBy: fastestBotName,
                room: rooms[roomCode],
              });
            }
          }, fastestBotDelay);
        }

        io.to(roomCode).emit('round_started', currentRoom);
      }
    }, 2200);
  });

  socket.on('update_answers', ({ roomCode, answers }) => {
    const room = rooms[roomCode];
    if (room && room.players[socket.id]) {
      room.players[socket.id].currentAnswers = answers;
    }
  });

  socket.on('press_stop', ({ roomCode, answers }) => {
    const room = rooms[roomCode];
    if (!room || room.state !== 'playing') return;
    if (room.botTimeout) clearTimeout(room.botTimeout);

    if (room.players[socket.id]) {
      room.players[socket.id].currentAnswers = answers;
    }

    room.state = 'voting';
    calculateScores(room);
    io.to(roomCode).emit('round_stopped', {
      stoppedBy: room.players[socket.id]?.nickname || 'Κάποιος',
      room,
    });
  });

  socket.on('toggle_veto', ({ roomCode, targetPlayerId, category }) => {
    const room = rooms[roomCode];
    if (!room || room.state !== 'voting') return;

    const key = `${targetPlayerId}_${category}`;
    if (!room.vetoes[key]) room.vetoes[key] = [];

    const idx = room.vetoes[key].indexOf(socket.id);
    if (idx === -1) {
      room.vetoes[key].push(socket.id);
    } else {
      room.vetoes[key].splice(idx, 1);
    }

    calculateScores(room);
    io.to(roomCode).emit('room_updated', room);
  });

  socket.on('finish_voting', ({ roomCode }) => {
    const room = rooms[roomCode];
    if (!room || room.hostId !== socket.id) return;

    Object.values(room.players).forEach((p) => {
      const totalRound = Object.values(p.roundPoints).reduce((a, b) => a + b, 0);
      p.score += totalRound;
    });

    room.state = 'waiting';
    io.to(roomCode).emit('room_updated', room);
  });

  socket.on('disconnect', () => {
    for (const code in rooms) {
      const room = rooms[code];
      if (room.players[socket.id]) {
        delete room.players[socket.id];
        const remainingIds = Object.keys(room.players);
        if (remainingIds.length === 0) {
          delete rooms[code];
        } else {
          if (room.hostId === socket.id) {
            room.hostId = remainingIds[0];
          }
          io.to(code).emit('room_updated', room);
        }
      }
    }
  });
});

app.use(express.static(path.join(__dirname, '../client/dist')));
app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/dist/index.html'));
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`🚀 Ο Server τρέχει στη θύρα ${PORT}!`);
});