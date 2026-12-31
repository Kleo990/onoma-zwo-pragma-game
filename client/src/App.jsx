import { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { Play, Hand, Users, Copy, Check, ThumbsDown, Clock, Crown, ArrowRight, Plus, X, Camera, Search, Trophy, RotateCcw, Lightbulb } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import confetti from 'canvas-confetti';
import QrScannerModal from './QrScannerModal';
import './App.css';

const socket = io(window.location.hostname === 'localhost' ? 'http://localhost:3001' : window.location.origin);

const GREEK_LETTERS = ['Α', 'Β', 'Γ', 'Δ', 'Ε', 'Ζ', 'Η', 'Θ', 'Ι', 'Κ', 'Λ', 'Μ', 'Ν', 'Ξ', 'Ο', 'Π', 'Ρ', 'Σ', 'Τ', 'Υ', 'Φ', 'Χ', 'Ψ', 'Ω'];

const BASIC_CATEGORIES = [
  'Όνομα',
  'Ζώο',
  'Φυτό',
  'Πράγμα',
  'Επάγγελμα',
  'Χώρα / Πόλη',
  'Καθηγητές',
  'Φαγητό / Γλυκό',
  'Τραγουδιστής',
  'Ταινία / Σειρά',
  'Ομάδα',
];

const TIME_OPTIONS = [30, 45, 60, 90, 120];

const DECKS = {
  classic: {
    name: '🏛️ Κλασικό',
    desc: 'Όνομα, Ζώο, Φυτό, Πράγμα, Επάγγελμα, Χώρα/Πόλη',
  },
  greekPop: {
    name: '🇬🇷 Ελληνική Κουλτούρα',
    desc: 'Φαγητό, Τραγουδιστής, Ελληνική Σειρά, Νησί, Ατάκα',
  },
  party: {
    name: '🔥 Καφρίλα & Party',
    desc: 'Δικαιολογία αργοπορίας, Αιτία χωρισμού, Κάτι στο ψυγείο...',
  },
};

const playSound = (type) => {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = type === 'tick' ? 600 : type === 'start' ? 880 : 220;
    if (type === 'stop') osc.type = 'sawtooth';
    gain.gain.exponentialRampToValueAtTime(0.00001, ctx.currentTime + 0.3);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    return;
  }
};

export default function App() {
  const [nickname, setNickname] = useState('');
  const [joinCode, setJoinCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase();
  });
  const [selectedDeck, setSelectedDeck] = useState('classic');
  const [roundDuration, setRoundDuration] = useState(60);
  const [maxRounds, setMaxRounds] = useState(15);
  const [customCategories, setCustomCategories] = useState(['Όνομα', 'Ζώο', 'Πράγμα']);
  const [newCatInput, setNewCatInput] = useState('');
  const [botDifficulty, setBotDifficulty] = useState('none');
  const [room, setRoom] = useState(null);
  const [answers, setAnswers] = useState({});
  const [spinLetter, setSpinLetter] = useState('Α');
  const [isSpinning, setIsSpinning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(60);
  const [copied, setCopied] = useState(false);
  const [stoppedByMsg, setStoppedByMsg] = useState('');
  const [catToast, setCatToast] = useState(null); // { category, text }
  const [hints, setHints] = useState({});
  const [checkBanner, setCheckBanner] = useState(null);
  const [checkingKey, setCheckingKey] = useState(null);
  const [mobileTab, setMobileTab] = useState('join');
  const [showScanner, setShowScanner] = useState(false);

  const answersRef = useRef(answers);
  const spinIntervalRef = useRef(null);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    socket.on('room_joined', (data) => setRoom(data));
    socket.on('room_updated', (data) => setRoom(data));
    socket.on('error_msg', (msg) => alert(msg));

    socket.on('progress_updated', ({ playerId, playerName, filledCategories, newlyFilledCat }) => {
      setRoom((prev) => {
        if (!prev || !prev.players || !prev.players[playerId]) return prev;
        return {
          ...prev,
          players: {
            ...prev.players,
            [playerId]: {
              ...prev.players[playerId],
              filledCategories,
            },
          },
        };
      });

      if (newlyFilledCat && playerId !== socket.id) {
        setCatToast({
          category: newlyFilledCat,
          text: `✍️ Ο/Η ${playerName} το συμπλήρωσε!`,
        });
        setTimeout(() => {
          setCatToast((curr) => (curr && curr.category === newlyFilledCat ? null : curr));
        }, 2500);
      }
    });

    socket.on('round_started', (updatedRoom) => {
      if (spinIntervalRef.current) clearInterval(spinIntervalRef.current);
      setRoom(updatedRoom);
      setAnswers({});
      setStoppedByMsg('');
      setIsSpinning(true);
      setCheckBanner(null);
      setHints({});

      let spins = 0;
      spinIntervalRef.current = setInterval(() => {
        setSpinLetter(GREEK_LETTERS[Math.floor(Math.random() * GREEK_LETTERS.length)]);
        playSound('tick');
        spins++;
        if (spins >= 20) {
          clearInterval(spinIntervalRef.current);
          setSpinLetter(updatedRoom.currentLetter);
          setTimeout(() => {
            setIsSpinning(false);
            setTimeLeft(updatedRoom.roundDuration || 60);
            playSound('start');
          }, 500);
        }
      }, 85);
    });

    socket.on('round_stopped', ({ stoppedBy, room: updatedRoom }) => {
      if (spinIntervalRef.current) clearInterval(spinIntervalRef.current);
      setIsSpinning(false);
      playSound('stop');
      setStoppedByMsg(`Ο/Η ${stoppedBy} πάτησε ΣΤΟΠ!`);
      setRoom(updatedRoom);
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
    });

    socket.on('word_check_result', ({ exists, word, playerName, category, room: updatedRoom }) => {
      setCheckingKey(null);
      setRoom(updatedRoom);
      const upperNoAccents = word
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase();

      setCheckBanner({
        exists,
        text: exists
          ? `✅ ΤΟ «${upperNoAccents}» ΥΠΑΡΧΕΙ! (${playerName} - ${category})`
          : `❌ ΤΟ «${upperNoAccents}» ΔΕΝ ΥΠΑΡΧΕΙ! Ακυρώθηκε αυτόματα.`,
      });
      if (!exists) playSound('stop');
    });

    socket.on('hint_received', ({ category, clue }) => {
      setHints((prev) => ({ ...prev, [category]: clue }));
      playSound('start');
    });

    return () => {
      if (spinIntervalRef.current) clearInterval(spinIntervalRef.current);
      socket.off();
    };
  }, []);

  useEffect(() => {
    if (!room || room.state !== 'playing' || isSpinning) return;
    if (timeLeft <= 0) {
      if (room.hostId === socket.id) {
        socket.emit('press_stop', { roomCode: room.code, answers: answersRef.current });
      }
      return;
    }
    const timer = setInterval(() => {
      setTimeLeft((prev) => prev - 1);
      if (timeLeft <= 10) playSound('tick');
    }, 1000);
    return () => clearInterval(timer);
  }, [room, timeLeft, isSpinning]);

  const toggleCategory = (cat) => {
    if (customCategories.includes(cat)) {
      setCustomCategories(customCategories.filter((c) => c !== cat));
    } else {
      setCustomCategories([...customCategories, cat]);
    }
  };

  const handleAddCustomCat = (e) => {
    e.preventDefault();
    const trimmed = newCatInput.trim();
    if (!trimmed) return;
    if (!customCategories.includes(trimmed)) {
      setCustomCategories([...customCategories, trimmed]);
    }
    setNewCatInput('');
  };

  const handleCreateRoom = () => {
    if (!nickname.trim()) return alert('Γράψε πρώτα ένα ψευδώνυμο!');
    if (selectedDeck === 'custom' && customCategories.length === 0) {
      return alert('Διάλεξε ή γράψε τουλάχιστον 1 κατηγορία για το Custom δωμάτιο!');
    }
    socket.emit('create_room', { nickname, deck: selectedDeck, roundDuration, customCategories, botDifficulty, maxRounds });
  };

  const handleJoinRoom = () => {
    if (!nickname.trim()) return alert('Γράψε πρώτα ένα ψευδώνυμο!');
    if (!joinCode.trim()) return alert('Γράψε τον κωδικό δωματίου!');
    socket.emit('join_room', { roomCode: joinCode, nickname });
  };

  const handleInputChange = (category, value) => {
    const updated = { ...answers, [category]: value };
    setAnswers(updated);
    socket.emit('update_answers', { roomCode: room.code, answers: updated });
  };

  const checkStartsWithLetter = (word, letter) => {
    if (!word || !word.trim()) return null;
    return word.trim()[0].toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === letter;
  };
    if (!room) {
    return (
      <div className="container">
        <h1>Όνομα - Ζώο - Πράγμα</h1>
        <p className="subtitle">Multiplayer Online Αρένα • Παίξε με την παρέα σου σε πραγματικό χρόνο</p>

        <div className="input-group" style={{ marginBottom: 0 }}>
          <label>Το ψευδώνυμό σου</label>
          <input
            type="text"
            placeholder="π.χ. Μπάμπης ο Σουγιάς..."
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
          />
        </div>

        <div className="mobile-tabs">
          <button
            className={`mobile-tab-btn ${mobileTab === 'join' ? 'active' : ''}`}
            onClick={() => setMobileTab('join')}
          >
            🔑 Έχω Κωδικό
          </button>
          <button
            className={`mobile-tab-btn ${mobileTab === 'create' ? 'active' : ''}`}
            onClick={() => setMobileTab('create')}
          >
            🆕 Νέο Δωμάτιο
          </button>
        </div>

        <div className="lobby-split-grid">
          <div className={`lobby-panel ${mobileTab !== 'create' ? 'hide-on-mobile' : ''}`}>
            <h2 style={{ marginBottom: '16px', fontSize: '1.3rem' }}>🆕 Δημιουργία Δωματίου</h2>

            <label>Αντίπαλοι (Παίξε με φίλους ή με Bots)</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '20px' }}>
              {[
                { id: 'none', label: '👥 Μόνο Φίλοι' },
                { id: 'easy', label: '🤖 Εύκολα Bots' },
                { id: 'medium', label: '🧠 Μέτρια Bots' },
                { id: 'hard', label: '🔥 Δύσκολα Bots' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBotDifficulty(opt.id)}
                  style={{
                    padding: '10px',
                    borderRadius: '10px',
                    border: botDifficulty === opt.id ? '2px solid #6366f1' : '1px solid #334155',
                    background: botDifficulty === opt.id ? 'rgba(99, 102, 241, 0.2)' : '#1e293b',
                    color: 'white',
                    fontWeight: 'bold',
                    fontSize: '0.9rem',
                    cursor: 'pointer',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Clock size={16} /> Χρόνος ανά γύρο (δευτερόλεπτα)
            </label>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '20px' }}>
              {TIME_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setRoundDuration(sec)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '10px',
                    border: roundDuration === sec ? '2px solid #6366f1' : '1px solid #334155',
                    background: roundDuration === sec ? 'rgba(99, 102, 241, 0.2)' : '#1e293b',
                    color: 'white',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                  }}
                >
                  {sec}
                </button>
              ))}
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Trophy size={16} /> Σύνολο Γύρων
            </label>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
              {[3, 5, 8, 10].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setMaxRounds(r)}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '10px',
                    border: maxRounds === r ? '2px solid #f59e0b' : '1px solid #334155',
                    background: maxRounds === r ? 'rgba(245, 158, 11, 0.2)' : '#1e293b',
                    color: 'white',
                    fontWeight: 'bold',
                    cursor: 'pointer',
                  }}
                >
                  {r}
                </button>
              ))}
            </div>

            <label>Διάλεξε πακέτο ή φτιάξε δικό σου</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '20px' }}>
              {Object.entries(DECKS).map(([key, deck]) => (
                <div
                  key={key}
                  className={`deck-card ${selectedDeck === key ? 'active' : ''}`}
                  style={{ padding: '14px' }}
                  onClick={() => setSelectedDeck(key)}
                >
                  <h3 style={{ fontSize: '1.05rem' }}>{deck.name}</h3>
                  <p style={{ fontSize: '0.85rem' }}>{deck.desc}</p>
                </div>
              ))}

              <div
                className={`deck-card ${selectedDeck === 'custom' ? 'active' : ''}`}
                style={{ padding: '14px' }}
                onClick={() => setSelectedDeck('custom')}
              >
                <h3 style={{ fontSize: '1.05rem' }}>✨ Custom Δωμάτιο</h3>
                <p style={{ fontSize: '0.85rem' }}>Διάλεξε βασικές κατηγορίες & πρόσθεσε δικές σου</p>
              </div>
            </div>

            {selectedDeck === 'custom' && (
              <div style={{ background: '#1e293b', padding: '16px', borderRadius: '14px', marginBottom: '20px', border: '1px solid #334155' }}>
                <label style={{ fontSize: '0.9rem', marginBottom: '8px' }}>Πάτα για επιλογή/αφαίρεση βασικών:</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
                  {BASIC_CATEGORIES.map((cat) => {
                    const active = customCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleCategory(cat)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '20px',
                          border: active ? '1px solid #10b981' : '1px solid #475569',
                          background: active ? 'rgba(16, 185, 129, 0.2)' : '#0f172a',
                          color: active ? '#34d399' : '#94a3b8',
                          fontSize: '0.85rem',
                          fontWeight: '600',
                          cursor: 'pointer',
                        }}
                      >
                        {active ? '✓ ' : '+ '}{cat}
                      </button>
                    );
                  })}
                </div>

                <label style={{ fontSize: '0.9rem', marginBottom: '8px' }}>Πρόσθεσε δική σου κατηγορία:</label>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                  <input
                    type="text"
                    placeholder="π.χ. Καθηγητής στο σχολείο..."
                    style={{ padding: '10px 14px', fontSize: '0.95rem' }}
                    value={newCatInput}
                    onChange={(e) => setNewCatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomCat(e);
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomCat}
                    style={{
                      background: '#6366f1',
                      color: 'white',
                      border: 'none',
                      borderRadius: '12px',
                      padding: '0 16px',
                      cursor: 'pointer',
                      fontWeight: 'bold',
                    }}
                  >
                    <Plus size={20} />
                  </button>
                </div>

                {customCategories.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px', paddingTop: '10px', borderTop: '1px solid #334155' }}>
                    {customCategories.map((cat) => (
                      <span
                        key={cat}
                        style={{
                          background: '#0f172a',
                          padding: '4px 10px',
                          borderRadius: '8px',
                          fontSize: '0.8rem',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          color: '#e2e8f0',
                        }}
                      >
                        {cat}
                        <X size={14} style={{ cursor: 'pointer', color: '#ef4444' }} onClick={() => toggleCategory(cat)} />
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button className="btn btn-primary" onClick={handleCreateRoom}>
              <Play size={22} /> Φτιάξε Δωμάτιο
            </button>
          </div>

          <div
            className={`lobby-panel ${mobileTab !== 'join' ? 'hide-on-mobile' : ''}`}
            style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            <div>
              <h2 style={{ marginBottom: '12px', fontSize: '1.3rem' }}>🔑 Έχεις Κωδικό;</h2>
              <p style={{ color: '#94a3b8', marginBottom: '20px', lineHeight: '1.5', fontSize: '0.95rem' }}>
                Ζήτα τον 4-ψήφιο κωδικό από τον φίλο σου που έφτιαξε το δωμάτιο και μπες κατευθείαν!
              </p>
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label>Κωδικός Δωματίου</label>
                <input
                  type="text"
                  maxLength={4}
                  placeholder="A7K9"
                  style={{
                    textTransform: 'uppercase',
                    fontSize: '1.6rem',
                    textAlign: 'center',
                    letterSpacing: '6px',
                    fontWeight: 'bold',
                  }}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                />
              </div>
            </div>

            <button className="btn btn-primary" style={{ background: '#10b981' }} onClick={handleJoinRoom}>
              <Users size={22} /> Είσοδος στο Δωμάτιο
            </button>

            <button
              type="button"
              className="btn"
              style={{
                                background: '#334155',
                color: 'white',
                border: '1px solid #475569',
              }}
              onClick={() => {
                if (!nickname.trim()) return alert('Γράψε πρώτα ένα ψευδώνυμο πάνω-πάνω!');
                setShowScanner(true);
              }}
            >
              <Camera size={22} /> Σάρωση QR Code
            </button>

            {showScanner && (
              <QrScannerModal
                onClose={() => setShowScanner(false)}
                onScanSuccess={(scannedCode) => {
                  setShowScanner(false);
                  setJoinCode(scannedCode);
                  socket.emit('join_room', { roomCode: scannedCode, nickname });
                }}
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  const isHost = room.hostId === socket.id;
  const playersList = Object.values(room.players || {}).sort((a, b) => b.score - a.score);
  const categories = room.categories || new Array();
  const deckTitle = room.deckName || DECKS[room.deck]?.name || '🏛️ Κλασικό';

  if (room.state === 'waiting') {
    const hostPlayer = room.players[room.hostId];
    return (
      <div className="container">
        <div
          style={{
            background: 'rgba(16, 185, 129, 0.15)',
            border: '1px solid #10b981',
            color: '#34d399',
            padding: '12px 20px',
            borderRadius: '14px',
            marginBottom: '24px',
            fontWeight: '600',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <span>✅ Είσαι μέσα στο δωμάτιο!</span>
          <span style={{ fontSize: '0.9rem', color: '#94a3b8' }}>
            Αρχηγός: <strong style={{ color: '#fbbf24' }}>{hostPlayer?.nickname}</strong>
          </span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '24px' }}>
          <div>
            <h1 style={{ textAlign: 'left', fontSize: '2.4rem' }}>Δωμάτιο Αναμονής</h1>
            <p style={{ color: '#94a3b8' }}>
              Πακέτο: <strong>{deckTitle}</strong> • Χρόνος: <strong>{room.roundDuration || 60}</strong>
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <div
              style={{
                background: 'white',
                padding: '14px',
                borderRadius: '14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title="Σκάναρε με την κάμερα του κινητού!"
            >
              <QRCodeSVG value={`${window.location.origin}/?room=${room.code}`} size={165} level="M" />
            </div>

            <div
              onClick={() => {
                navigator.clipboard.writeText(`${window.location.origin}/?room=${room.code}`);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              style={{
                background: '#0f172a',
                border: '2px dashed #6366f1',
                padding: '16px 24px',
                borderRadius: '16px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '16px',
              }}
            >
              <div>
                <div style={{ fontSize: '0.8rem', color: '#94a3b8' }}>ΚΩΔΙΚΟΣ (ΠΑΤΑ ΓΙΑ LINK)</div>
                <div style={{ fontSize: '2.2rem', fontWeight: '900', letterSpacing: '4px', color: '#818cf8' }}>{room.code}</div>
              </div>
              {copied ? <Check size={28} color="#10b981" /> : <Copy size={28} color="#94a3b8" />}
            </div>
          </div>
        </div>

        <div style={{ marginBottom: '28px', background: '#0f172a', padding: '16px', borderRadius: '14px', border: '1px solid #334155' }}>
          <div style={{ fontSize: '0.85rem', color: '#94a3b8', marginBottom: '8px' }}>
            ΚΑΤΗΓΟΡΙΕΣ ΑΥΤΟΥ ΤΟΥ ΔΩΜΑΤΙΟΥ ({categories.length}):
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {categories.map((cat) => (
              <span key={cat} style={{ background: '#1e293b', padding: '6px 12px', borderRadius: '8px', fontSize: '0.9rem', color: '#cbd5e1' }}>
                {cat}
              </span>
            ))}
          </div>
        </div>

        <h3 style={{ marginBottom: '16px', color: '#94a3b8' }}>Συνδεδεμένοι Παίκτες ({playersList.length})</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '16px', marginBottom: '36px' }}>
          {playersList.map((p) => (
            <div
              key={p.id}
              style={{
                background: '#0f172a',
                padding: '20px',
                borderRadius: '16px',
                border: p.id === socket.id ? '2px solid #6366f1' : '1px solid #334155',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {p.id === room.hostId && <Crown size={20} color="#fbbf24" />}
                <span style={{ fontWeight: 'bold', fontSize: '1.15rem' }}>
                  {p.nickname} {p.id === socket.id && <span style={{ fontSize: '0.85rem', color: '#818cf8' }}>(Εσύ)</span>}
                </span>
              </div>
              <span style={{ background: '#1e293b', padding: '6px 12px', borderRadius: '10px', fontWeight: 'bold', color: '#10b981' }}>
                {p.score} π.
              </span>
            </div>
          ))}
        </div>

        {isHost ? (
          <button className="btn btn-primary" onClick={() => socket.emit('start_round', { roomCode: room.code })}>
            <Play size={22} /> Γύρισε τη Ρουλέτα (Γύρος {(room.currentRound || 0) + 1}/{room.maxRounds || 5})
          </button>
        ) : (
          <div style={{ textAlign: 'center', padding: '22px', background: '#0f172a', borderRadius: '16px', border: '1px solid #334155', color: '#94a3b8', fontSize: '1.1rem' }}>
            🔒 Περιμένουμε τον αρχηγό (<strong style={{ color: '#f8fafc' }}>{hostPlayer?.nickname}</strong>) να ξεκινήσει το παιχνίδι...
          </div>
        )}
      </div>
    );
  }
    if (room.state === 'playing' && isSpinning) {
    return (
      <div className="container" style={{ textAlign: 'center', padding: '80px 20px' }}>
        <h2 style={{ marginBottom: '28px', color: '#94a3b8', fontSize: '1.8rem' }}>Η ρουλέτα γυρίζει για όλους...</h2>
        <div className="letter-badge" style={{ width: '150px', height: '150px', fontSize: '5.5rem', margin: '0 auto' }}>{spinLetter}</div>
      </div>
    );
  }

  if (room.state === 'playing' && !isSpinning) {
    const isMissingTeacherCategory = (cat) => {
      const cleanCat = cat.trim().toLowerCase();
      const isTeacher = 
        cleanCat === 'καθηγητές' ||
        cleanCat === 'καθηγητής' ||
        cleanCat === 'καθηγητες' ||
        cleanCat === 'καθηγητης' ||
        cleanCat === 'Καθηγητές' ||
        cleanCat === 'Καθηγητες' ||
        cleanCat === 'Καθηγητής' ||
        cleanCat === 'Καθηγητης';
      return isTeacher && ['Ξ', 'Θ', 'Ο', 'Ω'].includes(room.currentLetter);
    };

    const allFilled = categories.every(
      (cat) => isMissingTeacherCategory(cat) || (answers[cat] && answers[cat].trim().length > 1)
    );
    
    return (
      <div className="container">
        <div className="game-header">
          <div className="letter-box">
            <div className="letter-badge">{room.currentLetter}</div>
            <div>
              <div style={{ fontSize: '0.95rem', color: '#94a3b8' }}>Δωμάτιο: {room.code} • Παίκτες: {playersList.length}</div>
              <div style={{ fontWeight: 'bold', fontSize: '1.2rem' }}>{deckTitle}</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ background: 'rgba(245, 158, 11, 0.15)', border: '1px solid #fbbf24', padding: '8px 14px', borderRadius: '12px', fontWeight: 'bold', fontSize: '1rem' }}>
              💡 {room.players[socket.id]?.hintCoins || 0}/12
            </div>
            <div className="timer-box">
              <Clock size={28} /> {timeLeft}δ
            </div>
          </div>
        </div>

        <div className="categories-grid">
          {categories.map((cat) => {
            const isDouble = cat === room.doubleCategory;
            if (isMissingTeacherCategory(cat)) {
              return (
                <div className="input-group" key={cat} style={{ marginBottom: 0}}>
                  <label style={{ display: 'felx', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>{cat}</span>
                    {isDouble && (
                      <span style={{ background: 'rgba(245, 158, 11, 0.2)', color: '#fbbf24', padding: '2px 8px', borderRadius: '8px', fontSize: '0.75rem', fontWeight: '800' }}>
                        🔥 2x ΠΟΝΤΟΥΣ
                      </span>
                    )}
                    </label>
                  <div
                    style={{
                      width: '100%',
                      padding: '18px 22px',
                      borderRadius: '14px',
                      border: '2px dashed #475569',
                      background: 'rgba(15, 23, 42, 0.6)',
                      color: '#94a3b8',
                      fontSize: '1.15rem',
                      fontWeight: '800',
                      fontStyle: 'italic',
                      letterSpacing: '1px',
                      userSelect: 'none',
                    }}
                  >
                    🚫 ΔΕΝ ΥΠΑΡΧΕΙ
                  </div>
                </div>
              );
            }

            const isValid = checkStartsWithLetter(answers[cat], room.currentLetter);
            let inputClass = '';
            if (isValid === true) inputClass = 'valid-input';
            if (isValid === false) inputClass = 'input-input';

            return (
              <div className="input-group" key={cat} style={{ marginBottom: 0 }}>
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span>{cat}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {isDouble && (
                      <span style={{ background: 'rgba(245, 158, 11, 0.2)', color: '#fbbf24', padding: '2px 8px', borderRadius: '8px', fontSize: '0.75rem', fontWeight: '800' }}>
                        🔥 2x
                      </span>
                    )}
                    {(room.players[socket.id]?.hintCoins || 0) >= 12 && !hints[cat] && !(answers[cat] && answers[cat].trim()) && (
                      <button
                        type="button"
                        onClick={() => socket.emit('use_hint', { roomCode: room.code, category: cat })}
                        style={{
                          background: '#f59e0b',
                          color: '#0f172a',
                          border: 'none',
                          borderRadius: '8px',
                          padding: '3px 8px',
                          fontSize: '0.75rem',
                          fontWeight: '900',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'cetner',
                          gap: '4px',
                        }}
                      >
                        <Lightbulb size={13} /> Βοήθεια (12)
                      </button>
                    )}
                  </div>
                </label>
                <input
                  type="text"
                  className={inputClass}
                  style={isDouble ? { boxShadow: '0 0 0 2px rgba(245, 158, 11, 0.4)' } : {}}
                  placeholder={`Από ${room.currentLetter}...`}
                  value={answers[cat] || ''}
                  onChange={(e) => handleInputChange(cat, e.target.value)}
                />
                {hints[cat] && (
                  <div style={{ background: 'rgba(245, 158, 11, 0.15)', border: '1px solid #fde68a', padding: '8px 12px', borderRadius: '10px', fontSize: '0.85rem', marginTop: '6px', lineHeight: '1.4' }}>
                    💡 <strong>Στοιχείο:</strong> {hints[cat]}
                  </div>
                )}

                                {/* Προσωρινό μήνυμα όταν κάποιος συμπληρώνει αυτή την κατηγορία */}
                {catToast && catToast.category === cat && (
                  <div style={{ fontSize: '0.8rem', color: '#fbbf24', fontWeight: '700', marginTop: '6px' }}>
                    {catToast.text}
                  </div>
                )}

                {/* Μόνιμος μετρητής ποιοι έχουν συμπληρώσει τη συγκεκριμένη κατηγορία */}
                {(() => {
                  const doneCount = playersList.filter((p) => {
                    if (p.id === socket.id) return answers[cat] && answers[cat].trim().length > 1;
                    return (p.filledCategories || []).includes(cat);
                  }).length;
                  return doneCount > 0 ? (
                    <div style={{ fontSize: '0.78rem', color: '#34d399', marginTop: '4px', fontWeight: '600' }}>
                      ✓ {doneCount}/{playersList.length} έτοιμοι
                    </div>
                  ) : null;
                })()}
              </div>
            );
          })}
        </div>

        <button
          className="btn btn-stop"
          onClick={() => socket.emit('press_stop', { roomCode: room.code, answers })}
        >
          <Hand size={28} />{' '}
          {allFilled ? 'ΣΤΟΠ! ΤΑ ΕΓΡΑΨΑ ΟΛΑ!' : 'ΣΤΟΠ! (Σταμάτα τον χρόνο για όλους)'}
        </button>
      </div>
    );
  }

  if (room.state === 'voting') {
    return (
      <div className="container">
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <span style={{ background: 'rgba(239, 68, 68, 0.2)', color: '#f87171', padding: '8px 18px', borderRadius: '20px', fontWeight: 'bold' }}>
            {stoppedByMsg}
          </span>
          <h1 style={{ fontSize: '2.5rem', marginTop: '14px' }}>Το Δικαστήριο • Γράμμα «{room.currentLetter}»</h1>
          <p style={{ color: '#94a3b8' }}>20π. = Μοναδική κατηγορία • 10π. = Μοναδική λέξη • 5π. = Ίδια λέξη • Πάτα 👎 για ακύρωση!</p>
        </div>

        {checkBanner && (
          <div
            style={{
              background: checkBanner.exists ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.25)',
              border: `2px solid ${checkBanner.exists ? '#10b981' : '#ef4444'}`,
              color: checkBanner.exists ? '#34d399' : '#fca5a5',
              padding: '16px 20px',
              borderRadius: '14px',
              marginBottom: '20px',
              fontWeight: '900',
              fontSize: '1.15rem',
              textAlign: 'center',
              letterSpacing: '0.5px',
            }}
          >
            {checkBanner.text}
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginBottom: '32px' }}>
          {categories.map((cat) => {
            const isDouble = cat === room.doubleCategory;
            return (
            <div key={cat} style={{ background: '#0f172a', padding: '20px', borderRadius: '16px', border: isDouble ? '1px solid #f59e0b' : '1px solid #334155' }}>
              <div style={{ fontWeight: 'bold', color: '#818cf8', fontSize: '1.1rem', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span>{cat}</span>
                {isDouble && (
                  <span style={{ background: 'rgba(245, 158, 11, 0.2)', color: '#fbbf24', padding: '2px 8px', borderRadius: '8px', fontSize: '0.75rem' }}>
                    🔥 2x ΠΟΝΤΟΙ
                  </span>
                )}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '12px' }}>
                {playersList.map((p) => {
                  const ans = (p.currentAnswers && p.currentAnswers[cat]) || '—';
                  const pts = (p.roundPoints && p.roundPoints[cat]) || 0;
                  const key = `${p.id}_${cat}`;
                  const vetoList = (room.vetoes && room.vetoes[key]) || new Array();
                  const iVoted = vetoList.includes(socket.id);
                  const isVetoed = vetoList.length > playersList.length / 2;

                  return (
                    <div
                      key={p.id}
                      style={{
                        background: '#1e293b',
                        padding: '12px 16px',
                        borderRadius: '12px',
                        border: isVetoed ? '1px solid #ef4444' : '1px solid #334155',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '0.8rem', color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '6px'  }}>
                          <span>{p.nickname}</span>
                          {p.answerTimes && p.answerTimes[cat] && (
                            <span style={{ color: '#60a5fa', fontWeight: 'bold'}}>
                              ⏱️ {p.answerTimes[cat]}δ
                            </span>
                          )}
                        </div>
                      </div>

                      {ans !== '—' && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {isHost && (
                            <button
                              onClick={() => {
                                setCheckingKey(key);
                                socket.emit('verify_word', {
                                  roomCode: room.code,
                                  targetPlayerId: p.id,
                                  category: cat,
                                });
                              }}
                              disabled={checkingKey === key}
                              title="Έλεγχος αν υπάρχει η λέξη (Μόνο για Αρχηγό)"
                              style={{
                                background: '#1d4ed8',
                                color: 'white',
                                border: '1px solid #3b82f6',
                                borderRadius: '8px',
                                padding: '6px 9px',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                              }}
                            >
                              <Search size={15} />
                            </button>
                          )}

                          <button
                            onClick={() =>
                              socket.emit('toggle_veto', {
                                roomCode: room.code,
                                targetPlayerId: p.id,
                                category: cat,
                              })
                            }
                            style={{
                              background: iVoted ? '#ef4444' : '#0f172a',
                              color: 'white',
                              border: '1px solid #475569',
                              borderRadius: '8px',
                              padding: '6px 10px',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <ThumbsDown size={15} /> {vetoList.length > 0 && vetoList.length}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            );
          })}
        </div>

        {isHost ? (
          <button className="btn btn-primary" onClick={() => socket.emit('finish_voting', { roomCode: room.code })}>
            <ArrowRight size={22} /> {room.currentRound >= room.maxRounds ? '🏆 Δες το Τελικό Βάθρο Νικητών!' : 'Επικύρωση Βαθμών & Επόμενος Γύρος'} Επικύρωση Βαθμών & Επόμενος Γύρος
          </button>
        ) : (
          <div style={{ textAlign: 'center', padding: '16px', background: '#0f172a', borderRadius: '14px', color: '#94a3b8' }}>
            ⏳ Ο αρχηγός θα επικυρώσει τους βαθμούς μόλις τελειώσετε τη συζήτηση!
          </div>
        )}
      </div>
    );
  }
  if (room.state === 'finished') {
    const [first, second, third] = playersList;

    return (
      <div className="container" style={{ textAlign: 'center' }}>
        <Trophy size={64} color="#fbbf24" style={{ margin: '0 auto 12px' }} />
        <h1>Τελικά Αποτελέσματα</h1>
        <p style={{ color: '#94a3b8' }}>Ολοκληρώθηκαν και οι {room.maxRounds} γύροι!</p>

        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-end', gap: '14px', margin: '36px 0', minHeight: '220px' }}>
          {second && (
            <div style={{ flex: 1, maxWidth: '180px' }}>
              <div style={{ fontWeight: 'bold' }}>{second.nickname}</div>
              <div style={{ color: '#94a3b8', marginBottom: '8px' }}>{second.score} π.</div>
              <div style={{ height: '1110px', background: 'linear-gradient(180deg, #94a3b8, #475569)', borderRadius: '16px 16px 0 0', display: 'flex', justifyContent: 'center', alignItems: 'center', fontSize: '2.5rem' }}>
                🥈
              </div>
            </div>
          )}

          {first && (
            <div style={{ flex: 1, maxWidth: '200px' }}>
              <Crown size={32} color="#fbbf24" style={{ margin: '0 auto 4px' }} />
              <div style={{ fontWeight: '900', fontSize: '1.3rem', color: '#fbbf24' }}>{first.nickname}</div>
              <div style={{ color: '#10b981', fontWeight: '900', marginBottom: '8px' }}>{first.score} π.</div>
              <div style={{ height: '155px', background: 'linear-gradient(180deg, #fbbf24, #d97706)', borderRadius: '16px 16px 0 0', display: 'flex', justifyContent: 'center', alignItems: 'center', fontSize: '3.2rem' }}>
                🥇
              </div>
            </div>
          )}

          {third && (
            <div style={{ flex: 1, maxWidth: '180px' }}>
              <div style={{ fontWeight: 'bold' }}>{third.nickname}</div>
              <div style={{ color: '#94a3b8', marginBottom: '8px' }}>{third.score} π.</div>
              <div style={{ height: '85px', background: 'linear-gradient(180deg, #d97706, #78350f)', borderRadius: '16px 16px 0 0', display: 'flex', justifyContent: 'center', alignItems: 'center', fontSize: '2.2rem' }}>
                🥉
              </div>
            </div>
          )}
        </div>
        
        {/* Σύνοψη Κερδισμένων Νομισμάτων Βοηθείας (💡) στον Γύρο */}
        <div
          style={{
            background: '#0f172a',
            padding: '16px 20px',
            borderRadius: '14px',
            border: '1px solid #334155',
            marginBottom: '24px',
          }}
        >
          <div style={{ fontSize: '0.85rem', color: '#fbbf24', marginBottom: '10px', fontWeight: 'bold' }}>
            💡 ΠΟΝΤΟΙ ΒΟΗΘΕΙΑΣ ΑΥΤΟΥ ΤΟΥ ΓΥΡΟΥ:
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {playersList.map((p) => (
              <div
                key={p.id}
                style={{
                  background: '#1e293b',
                  padding: '8px 14px',
                  borderRadius: '10px',
                  fontSize: '0.95rem',
                }}
              >
                <strong>{p.nickname}:</strong>{' '}
                <span style={{ color: '#fbbf24', fontWeight: 'bold' }}>+{p.roundCoins || 0} 💡</span>
                <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>
                  (Σύνολο: {p.hintCoins || 0}/12)
                </span>
              </div>
            ))}
          </div>
        </div>

        {isHost ? (
          <button className="btn btn-primary" onClick={() => socket.emit('restart_game', { roomCode: room.code })}>
            <RotateCcw size={22}/> Παίξε Νέο Παιχνίδι (Ίδια Παρέα)
          </button>
        ) : (
          <div style={{ padding: '16px', background: '#0f172a', borderRadius: '14px', color: '#94a3b8' }}>
            ⏳ Περιμένουμε τον αρχηγό να ξεκινήσει νέο τουρνουά!
          </div>
        )}
        </div>
    );
  }

  return null;
}