import { useEffect } from 'react';
import { Html5QrcodeScanner } from 'html5-qrcode';
import { X } from 'lucide-react';

export default function QrScannerModal({ onScanSuccess, onClose }) {
  useEffect(() => {
    const scanner = new Html5QrcodeScanner(
      'qr-reader-box',
      { fps: 10, qrbox: { width: 230, height: 230 } },
      false
    );

    scanner.render(
      (decodedText) => {
        scanner.clear().catch(() => {});
        // Βρίσκει τον 4-ψήφιο κωδικό είτε σκάναρε ολόκληρο URL (?room=ABCD) είτε σκέτο κωδικό (ABCD)
        let extractedCode = decodedText.trim();
        try {
          const url = new URL(decodedText);
          const roomParam = url.searchParams.get('room');
          if (roomParam) extractedCode = roomParam;
        } catch (e) {
          // Δεν ήταν URL, κρατάμε το κείμενο ως έχει
        }
        onScanSuccess(extractedCode.toUpperCase());
      },
      () => {
        // Αγνοούμε τα ενδιάμεσα frames που δεν έχουν QR
      }
    );

    return () => {
      scanner.clear().catch(() => {});
    };
  }, [onScanSuccess]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.92)',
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
          borderRadius: '20px',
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
            width: '36px',
            height: '36px',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={20} />
        </button>

        <h3 style={{ marginBottom: '8px', fontSize: '1.3rem' }}>📷 Σάρωση QR Δωματίου</h3>
        <p style={{ color: '#94a3b8', fontSize: '0.9rem', marginBottom: '16px' }}>
          Σημάδεψε το QR Code στην οθόνη του αρχηγού
        </p>

        <div
          id="qr-reader-box"
          style={{
            borderRadius: '14px',
            overflow: 'hidden',
            background: '#0f172a',
          }}
        />
      </div>
    </div>
  );
}