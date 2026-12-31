const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const { BOT_PROFILES, generateBotAnswers, TEACHERS_LIST } = require('./botData');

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
const roomTimers = {};

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 6).toUpperCase();
}

function normalizeFirstLetter(word) {
  if (!word || !word.trim()) return '';
  return word.trim()[0].toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function calculateScores(room) {
  const categories = room.categories || [];
  const players = Object.values(room.players || {});

  players.forEach((p) => {
    p.roundPoints = {};
    p.roundCoins = 0;
    categories.forEach((cat) => (p.roundPoints[cat] = 0));
  });

  categories.forEach((cat) => {
    const validEntries = [];
    const multiplier = cat === room.doubleCategory ? 2 : 1;

    players.forEach((p) => {
      const ans = ((p.currentAnswers && p.currentAnswers[cat]) || '').trim();
      const key = `${p.id}_${cat}`;
      const isAutoRejected = room.autoRejected && room.autoRejected[key];
      const isVetoed =
        isAutoRejected ||
        (room.vetoes && room.vetoes[key] && room.vetoes[key].length > players.length / 2);

      if (!isVetoed && ans.length > 1 && normalizeFirstLetter(ans) === room.currentLetter) {
        validEntries.push({
          playerId: p.id,
          normalizedWord: ans.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
        });
      }
    });

    if (validEntries.length === 1) {
      room.players[validEntries[0].playerId].roundPoints[cat] = 20 * multiplier;
    } else if (validEntries.length > 1) {
      validEntries.forEach((entry) => {
        const duplicates = validEntries.filter((e) => e.normalizedWord === entry.normalizedWord).length;
        const basePts = duplicates > 1 ? 5 : 10;
        room.players[entry.playerId].roundPoints[cat] = basePts * multiplier;
      });
    }
  });

  // +3 νομίσματα βοήθειας σε όποιον πάτησε ΣΤΟΠ
  if (room.stoppedById && room.players[room.stoppedById]) {
    room.players[room.stoppedById].roundCoins += 3;
  }

  // +4 νομίσματα στον μοναδικό της κατηγορίας ή +2 στον πιο γρήγορο
  categories.forEach((cat) => {
    const validPlayers = players.filter((p) => (p.roundPoints[cat] || 0) > 0);
    if (validPlayers.length === 1) {
      validPlayers[0].roundCoins += 4;
    } else if (validPlayers.length > 1) {
      const fastest = validPlayers.reduce((best, curr) => {
        const tBest = (best.answerTimes && best.answerTimes[cat]) || 999;
        const tCurr = (curr.answerTimes && curr.answerTimes[cat]) || 999;
        return tCurr < tBest ? curr : best;
      });
      fastest.roundCoins += 2;
    }
  });
}

async function checkWordExistsOnline (word, category) {
  const cleanWord = word.trim();
  if (cleanWord.length < 2) return false;

  // Αν η κατηογρία είναι Καθηγητές, ελέγχουμε ΑΠΟΚΛΕΙΣΤΙΚΑ τη λίστα των καθηγητών σου!
  const cleanCat = (category || '').trim().toLowerCase();
  if (cleanCat === 'καθηγητές' || cleanCat === 'καθηγητής' || cleanCat === 'καθηγητες' || cleanCat === 'καθηγητης' || cleanCat === 'Καθηγητές' || cleanCat === 'Καθηγητες' || cleanCat === 'Καθηγητής' || cleanCat === 'Καθηγητης') {
    const normInput = cleanWord.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return TEACHERS_LIST.some((teacher) => {
      const normTeacher = teacher.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return normTeacher === normInput;
    });
  }

  try {
    // 1. Έλεγχος στο Ελληνικό Βικιλεξικό (Wiktionary API)
    const wiktRes = await fetch(
      `https://el.wiktionary.org/w/api.php?action=query&titles=${encodeURIComponent(cleanWord)}&format=json&origin=*`
    );
    const wiktData = await wiktRes.json();
    const wiktPages = wiktData?.query?.pages || {};
    if (!wiktPages['-1']) return true; // Βρέθηκε στο λεξικό!

    // 2. Έλεγχος στην Ελληνική Βικιπαίδεια (για Ονόματα, Πόλεις, Χώρες, Ζώα, Φυτά, Τραγουδιστές κτλ.)
    const wikiRes = await fetch(
      `https://el.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanWord)}&srlimit=1&format=json&origin=*`
    );
    const wikiData = await wikiRes.json();
    const firstHit = wikiData?.query?.search?.[0]?.title || '';
    const normWord = cleanWord.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const normHit = firstHit.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (normHit && (normHit === normWord || normHit.startsWith(normWord + ' ') || normHit.includes(' ' + normWord))) {
      return true;
    }

    // 3. Έλεγχος στο Google Suggest (αν ο κόσμος το ψάχνει όντως στο Google στα ελληνικά)
    const gRes = await fetch(
      `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(cleanWord)}`
    );
    const gData = await gRes.json();
    const suggestions = gData?.[1] || [];
    const exactMatch = suggestions.some((s) => {
      const normS = s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return normS === normWord || normS.startsWith(normWord + ' ');
    });
    if (exactMatch) return true;

    return false;
  } catch (err) {
    // Αν υπάρξει πρόβλημα δικτύου στον έλεγχο, δεν αδικούμε τον παίκτη
    return true;
  }
}

io.on('connection', (socket) => {
  socket.on('create_room', ({ nickname, deck, roundDuration, customCategories, botDifficulty, maxRounds }) => {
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
        hintCoins: 0,
        answerTimes: {},
        currentAnswers: {},
        roundPoints: {},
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
          filledCategories: [],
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
      state: 'waiting',
      currentLetter: 'Α',
      usedLetters: [],
      vetoes: {},
      autoRejected: {},
      players,
      maxRounds: Number(maxRounds) || 5,
      currentRound: 0,
      doubleCategory: null,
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
      hintCoins: 0,
      answerTimes: {},
      filledCategories: [],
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
    room.currentRound += 1;
    room.doubleCategory = room.categories[Math.floor(Math.random() * room.categories.length)];
    room.stoppedById = null;
    room.roundStartTime = Date.now() + 2200;

    const available = GREEK_LETTERS.filter((l) => !room.usedLetters.includes(l));
    const pool = available.length > 0 ? available : GREEK_LETTERS;
    const chosenLetter = pool[Math.floor(Math.random() * pool.length)];

    room.usedLetters.push(chosenLetter);
    room.currentLetter = chosenLetter;
    room.state = 'playing';
    room.vetoes = {};
    room.autoRejected = {};

    let fastestBotDelay = null;
    let fastestBotName = '';

    Object.values(room.players).forEach((p) => {
      p.currentAnswers = {};
      p.roundPoints = {};
      p.answerTimes = {};
      p.filledCategories = [];
      if (p.isBot) {
        p.currentAnswers = generateBotAnswers(chosenLetter, room.categories, p.difficulty);
        p.filledCategories = Object.keys(p.currentAnswers).filter(
          (k) => p.currentAnswers[k] && p.currentAnswers[k].trim().length > 1
        );

        room.categories.forEach((c) => { if (p.currentAnswers[c]) p.answerTimes[c] = +(Math.random() * 15 + 5).toFixed(1); });
        const ratio = room.roundDuration / 60;
        const minSec = Math.max(8, Math.floor(p.stopDelayMin * ratio));
        const maxSec = Math.max(12, Math.floor(p.stopDelayMax * ratio));
        const delayMs = (Math.floor(Math.random() * (maxSec - minSec + 1)) + minSec) * 1000 + 2200;

        if (fastestBotDelay === null || delayMs < fastestBotDelay) {
          fastestBotDelay = delayMs;
          fastestBotName = p.nickname;
        }
      }
    });

    if (roomTimers[roomCode]) clearTimeout(roomTimers[roomCode]);
    if (fastestBotDelay !== null) {
      roomTimers[roomCode] = setTimeout(() => {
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

    io.to(roomCode).emit('round_started', room);
  });

    socket.on('update_answers', ({ roomCode, answers }) => {
    const room = rooms[roomCode];
    if (room && room.players[socket.id]) {
      room.players[socket.id].currentAnswers = answers;

      const prevFilled = room.players[socket.id].filledCategories || [];
      const currentFilled = room.categories.filter((cat) => {
        const cleanCat = cat.trim().toLowerCase();
        const isTeacher = ['καθηγητές', 'καθηγητής', 'καθηγητες', 'καθηγητης'].includes(cleanCat);
        if (isTeacher && ['Ξ', 'Θ', 'Ο', 'Ω'].includes(room.currentLetter)) return true;
        const hasText = answers[cat] && answers[cat].trim().length > 1;
        if (hasText && !room.players[socket.id].answerTimes[cat]) {
          const elapsed = Math.max(0.5, +((Date.now() - room.roundStartTime) / 1000).toFixed(1));
          room.players[socket.id].answerTimes[cat] = elapsed;
        } else if (!hasText) {
          delete room.players[socket.id].answerTimes[cat];
        }
        return answers[cat] && answers[cat].trim().length > 1;
      });

      // Βρίσκουμε αν μόλις συμπλήρωσε μια νέα κατηγορία
      const newlyFilledCat = currentFilled.find((c) => !prevFilled.includes(c)) || null;
      room.players[socket.id].filledCategories = currentFilled;

      io.to(roomCode).emit('progress_updated', {
        playerId: socket.id,
        playerName: room.players[socket.id].nickname,
        filledCategories: currentFilled,
        newlyFilledCat,
      });
    }
  });

  socket.on('press_stop', ({ roomCode, answers }) => {
    const room = rooms[roomCode];
    if (!room || room.state !== 'playing') return;
    if (roomTimers[roomCode]) clearTimeout(roomTimers[roomCode]);

    if (room.players[socket.id]) {
      room.players[socket.id].currentAnswers = answers;
    }

    room.stoppedById = socket.id;
    room.state = 'voting';
    calculateScores(room);
    players.forEach((p) => (p.roundCoins = 0));

    if (room.stoppedById && room.players[room.stoppedById]) {
      room.players[room.stoppedById].roundCoins += 3;
    }

    categories.forEach((cat) => {
      const validPlayers = players.filter((p) => (p.roundPoints[cat] || 0) > 0);
      if (validPlayers.length === 1) {
        validPlayers[0].roundCoins += 4;
      } else if (validPlayers.length > 1) {
        const fastest = validPlayers.reduce((best, curr) => {
          const tBest = best.answerTimes[cat] || 999;
          const tCurr = curr.answerTimes[cat] || 999;
          return tCurr < tBest ? curr : best;
        });
        fastest.roundCoins += 2;
      }
    });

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

  socket.on('verify_word', async ({ roomCode, targetPlayerId, category }) => {
    const room = rooms[roomCode];
    if (!room || room.state !== 'voting' || room.hostId !== socket.id) return;

    const targetPlayer = room.players[targetPlayerId];
    if (!targetPlayer) return;

    const word = (targetPlayer.currentAnswers[category] || '').trim();
    if (!word) return;

    const exists = await checkWordExistsOnline(word, category);
    const key = `${targetPlayerId}_${category}`;

    if (!exists) {
      if (!room.autoRejected) room.autoRejected = {};
      room.autoRejected[key] = true;
      calculateScores(room);

      io.to(roomCode).emit('word_check_result', {
        exists: false,
        word,
        playerName: targetPlayer.nickname,
        category,
        room,
      });
    } else {
      io.to(roomCode).emit('word_check_result', {
        exists: true,
        word,
        playerName: targetPlayer.nickname,
        category,
        room,
      });
    }
  });

  socket.on('finish_voting', ({ roomCode }) => {
    const room = rooms[roomCode];
    if (!room || room.hostId !== socket.id) return;

    Object.values(room.players).forEach((p) => {
      const totalRound = Object.values(p.roundPoints).reduce((a, b) => a + b, 0);
      p.score += totalRound;
      p.hintCoins = (p.hintCoins || 0) + (p.roundCoins || 0);
    });

    if (room.currentRound >= room.maxRounds) {
      room.state = 'finished';
    } else {
      room.state = 'waiting';
    }
    io.to(roomCode).emit('room_updated', room);
  });

  socket.on('restart_game', ({ roomCode }) => {
    const room = rooms[roomCode];
    if (!room || room.hostId !== socket.id) return;

    room.currentRound = 0;
    room.usedLetters = [];
    room.state = 'waiting';
    Object.values(room.players).forEach((p) => {
      p.score = 0;
      p.hintCoins = 0;
      p.answerTimes = {};
      p.currentAnswers = {};
      p.roundPoints = {};
    });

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

    socket.on('use_hint', async ({ roomCode, category }) => {
    const room = rooms[roomCode];
    const player = room?.players?.[socket.id];
    if (!room || room.state !== 'playing' || !player) return;
    if ((player.hintCoins || 0) < 12) return;

    const botAns = generateBotAnswers(room.currentLetter, [category], 'hard');
    const targetWord = botAns[category];

    if (!targetWord || targetWord.includes('δεν βρήκα')) {
      socket.emit('error_msg', 'Δεν βρέθηκε διαθέσιμο στοιχείο για αυτή την κατηγορία!');
      return;
    }

    player.hintCoins -= 12;
    let clueText = `Ξεκινάει από «${room.currentLetter}», έχει ${targetWord.length} γράμματα και τελειώνει σε «-${targetWord.slice(-2)}»`;

    const cleanCat = category.trim().toLowerCase();
    const isTeacher = ['καθηγητές', 'καθηγητής', 'καθηγητες', 'καθηγητης'].includes(cleanCat);

    if (isTeacher) {
      clueText = `Επώνυμο καθηγητή: ${targetWord.length} γράμματα, τελειώνει σε «-${targetWord.slice(-3)}»`;
    } else {
      try {
        const wikiRes = await fetch(
          `https://wikipedia.org{encodeURIComponent(targetWord)}`
        );
        if (wikiRes.ok) {
          const wikiData = await wikiRes.json();
          if (wikiData.extract) {
            // Παίρνουμε την 1η πρόταση και κρύβουμε τη λέξη με _____
            const firstSentence = wikiData.extract.split('.')[0] + '.';
            const regex = new RegExp(targetWord.slice(0, -1) + '[α-ωά-ώ]*', 'gi');
            clueText = firstSentence.replace(regex, '_____');
          }
        }
      } catch (e) {}
    }

    socket.emit('hint_received', {
      category,
      clue: clueText,
      remainingCoins: player.hintCoins,
    });
    io.to(roomCode).emit('room_updated', room);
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