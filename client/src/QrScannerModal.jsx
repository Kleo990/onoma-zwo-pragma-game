import { useEffect, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { X } from 'lucide-react';

export default function QrScannerModal({ onScanSuccess, onClose }) {
  const [camError, setCamError] = useState('');

  useEffect(() => {
    const html5QrCode = new Html5Qrcode('qr-reader-direct');
    let isScanning = false;

    const startCamera = async () => {
      try {
        await html5QrCode.start(
          { facingMode: 'environment' }, // Ανοίγει κατευθείαν την πίσω κάμερα!
          {
            fps: 20, // Διπλάσια ταχύτητα ανάγνωσης
            qrbox: { width: 250, height: 250 },
            aspectRatio: 1.0,
          },
          (decodedText) => {
            if (!isScanning) return;
            isScanning = false;
            html5QrCode.stop().catch(() => undefined);

            let extractedCode = decodedText.trim();
            try {
              const url = new URL(decodedText);
              const roomParam = url.searchParams.get('room');
              if (roomParam) extractedCode = roomParam;
            } catch {
              // Keep the raw QR value if it is not a URL.
            }

            onScanSuccess(extractedCode.toUpperCase());
          },
          () => undefined
        );
        isScanning = true;
      } catch {
        setCamError('Δεν δόθηκε άδεια στην κάμερα ή δεν βρέθηκε κάμερα στη συσκευή.');
      }
    };

    startCamera();

    return () => {
      if (isScanning) {
        html5QrCode.stop().catch(() => undefined);
      }
    };
  }, [onScanSuccess]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.95)',
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        padding: '20px',
      }}
    >
      <div
        style={{
          background: '#1e293b',
          padding: '24px',
          borderRadius: '24px',
          width: '100%',
          maxWidth: '400px',
          border: '1px solid #334155',
          position: 'relative',
          textAlign: 'center',
        }}
      >
        <button
          onClick={onClose}
          style={{
            position: 'absolute',
            top: '14px',
            right: '14px',
            background: '#0f172a',
            border: 'none',
            color: 'white',
            borderRadius: '50%',
            width: '38px',
            height: '38px',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            cursor: 'pointer',
            zIndex: 10,
          }}
        >
          <X size={20} />
        </button>

        <h3 style={{ marginBottom: '6px', fontSize: '1.35rem' }}>📷 Σάρωση QR</h3>
        <p style={{ color: '#94a3b8', fontSize: '0.9rem', marginBottom: '16px' }}>
          Σημάδεψε το τετράγωνο στην οθόνη του αρχηγού
        </p>

        {camError ? (
          <div style={{ padding: '20px', color: '#f87171', background: '#0f172a', borderRadius: '14px' }}>
            {camError}
          </div>
        ) : (
          <div
            id="qr-reader-direct"
            style={{
              width: '100%',
              borderRadius: '16px',
              overflow: 'hidden',
              background: '#000',
              border: '2px solid #6366f1',
            }}
          />
        )}
      </div>
    </div>
  );
}