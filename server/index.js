const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');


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
  const categories = DECKS[room.deck].categories;
  const players = Object.values(room.players);

  // Αρχικοποίηση πόντων γύρου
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
      // Μοναδική κατηγορία (20 πόντοι!)
      room.players[validEntries[0].playerId].roundPoints[cat] = 20;
    } else if (validEntries.length > 1) {
      validEntries.forEach((entry) => {
        const duplicates = validEntries.filter((e) => e.normalizedWord === entry.normalizedWord).length;
        // 5 πόντοι αν το έγραψε κι άλλος, 10 πόντοι αν είναι μοναδική λέξη
        room.players[entry.playerId].roundPoints[cat] = duplicates > 1 ? 5 : 10;
      });
    }
  });
}

io.on('connection', (socket) => {
  // Δημιουργία Δωματίου
  socket.on('create_room', ({ nickname, deck }) => {
    const roomCode = generateRoomCode();
    rooms[roomCode] = {
      code: roomCode,
      hostId: socket.id,
      deck: deck || 'classic',
      state: 'waiting', // waiting | spinning | playing | voting
      currentLetter: 'Α',
      usedLetters: [],
      vetoes: {},
      players: {
        [socket.id]: {
          id: socket.id,
          nickname,
          score: 0,
          currentAnswers: {},
          roundPoints: {},
        },
      },
    };

    socket.join(roomCode);
    socket.emit('room_joined', rooms[roomCode]);
  });

  // Είσοδος σε Δωμάτιο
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

  // Έναρξη Γύρου (Ρουλέτα)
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
        rooms[roomCode].state = 'playing';
        io.to(roomCode).emit('round_started', rooms[roomCode]);
      }
    }, 2200);
  });

  // Συγχρονισμός απαντήσεων καθώς γράφει ο παίκτης
  socket.on('update_answers', ({ roomCode, answers }) => {
    const room = rooms[roomCode];
    if (room && room.players[socket.id]) {
      room.players[socket.id].currentAnswers = answers;
    }
  });

  // Πάτημα ΣΤΟΠ!
  socket.on('press_stop', ({ roomCode, answers }) => {
    const room = rooms[roomCode];
    if (!room || room.state !== 'playing') return;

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

  // Ψηφοφορία «Άκυρο» (Veto)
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

  // Οριστικοποίηση Βαθμών & Επιστροφή στο Lobby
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

  // Αποσύνδεση παίκτη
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

// Σερβίρει το χτισμένο frontend (client/dist)
app.use(express.static(path.join(__dirname, '../client/dist')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/dist/index.html'));
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`🚀 Ο Server τρέχει στη θύρα ${PORT}!`);
});