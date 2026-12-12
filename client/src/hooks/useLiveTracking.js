// Live pickup tracking for one reservation.
// The receiver can share GPS (watchPosition → Socket.IO); the donor watches the same room.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getSocket, emitWithAck } from '../services/socket.js';
import { haversineKm, geolocationErrorMessage, isGeolocationAvailable } from '../utils/geo.js';

const SEND_EVERY_MS = 5000;
const SEND_AFTER_MOVE_KM = 0.015; // 15 m

export default function useLiveTracking(claimId, { enabled = true } = {}) {
  const [status, setStatus] = useState('idle'); // idle | connecting | ready | ended | unavailable
  const [role, setRole] = useState(null); // 'receiver' | 'donor'
  const [position, setPosition] = useState(null); // latest traveller position { lat, lng, accuracy, at }
  const [travellerOnline, setTravellerOnline] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [message, setMessage] = useState('');

  const watchIdRef = useRef(null);
  const lastSentRef = useRef({ at: 0, pos: null });
  const claimRef = useRef(claimId);
  claimRef.current = claimId;

  const clearWatch = useCallback(() => {
    if (watchIdRef.current !== null && isGeolocationAvailable()) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    watchIdRef.current = null;
  }, []);

  const stopSharing = useCallback((notifyServer = true) => {
    clearWatch();
    setSharing(false);
    lastSentRef.current = { at: 0, pos: null };
    if (notifyServer && claimRef.current) getSocket().emit('tracking:stop', { claimId: claimRef.current });
  }, [clearWatch]);

  const startSharing = useCallback(() => {
    if (!isGeolocationAvailable() || window.isSecureContext === false) {
      setMessage(geolocationErrorMessage());
      return;
    }
    setMessage('');
    clearWatch();
    setSharing(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const fix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          heading: pos.coords.heading,
          speed: pos.coords.speed,
        };
        setPosition({ ...fix, at: Date.now() });
        setTravellerOnline(true);

        const last = lastSentRef.current;
        const movedKm = last.pos ? haversineKm(last.pos, fix) : Infinity;
        if (Date.now() - last.at < SEND_EVERY_MS && movedKm < SEND_AFTER_MOVE_KM) return;
        lastSentRef.current = { at: Date.now(), pos: fix };
        getSocket().emit('location:update', { claimId: claimRef.current, ...fix });
      },
      (err) => {
        setMessage(geolocationErrorMessage(err));
        if (err?.code === 1) stopSharing();
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
  }, [clearWatch, stopSharing]);

  useEffect(() => {
    if (!enabled || !claimId) return undefined;
    const socket = getSocket();
    let cancelled = false;
    setStatus('connecting');

    const join = async () => {
      const res = await emitWithAck('tracking:join', { claimId });
      if (cancelled) return;
      if (!res?.ok) {
        setStatus('unavailable');
        setMessage(res?.message || 'Live tracking is not available.');
        return;
      }
      setRole(res.role);
      setStatus('ready');
      setMessage('');
      if (res.position) {
        setPosition(res.position);
        setTravellerOnline(Date.now() - res.position.at < 60000);
      }
    };

    const onConnect = () => { join(); };
    const onConnectError = (err) => {
      if (cancelled) return;
      if (err?.message === 'unauthorized') {
        setStatus('unavailable');
        setMessage('Your session has expired. Please sign in again to use live tracking.');
        return;
      }
      setStatus('connecting');
      setMessage('Waking up the live server… this can take up to a minute on the free plan.');
    };
    const onUpdate = ({ claimId: id, position: pos }) => {
      if (id !== claimRef.current) return;
      setPosition(pos);
      setTravellerOnline(true);
    };
    const onStopped = ({ claimId: id }) => {
      if (id === claimRef.current) setTravellerOnline(false);
    };
    const onEnded = ({ claimId: id }) => {
      if (id !== claimRef.current) return;
      stopSharing(false);
      setTravellerOnline(false);
      setPosition(null);
      setStatus('ended');
    };

    socket.on('connect', onConnect);
    socket.on('connect_error', onConnectError);
    socket.on('location:update', onUpdate);
    socket.on('tracking:stopped', onStopped);
    socket.on('tracking:ended', onEnded);
    if (socket.connected) join();

    return () => {
      cancelled = true;
      socket.off('connect', onConnect);
      socket.off('connect_error', onConnectError);
      socket.off('location:update', onUpdate);
      socket.off('tracking:stopped', onStopped);
      socket.off('tracking:ended', onEnded);
      if (watchIdRef.current !== null) {
        clearWatch();
        socket.emit('tracking:stop', { claimId });
      }
      socket.emit('tracking:leave', { claimId });
    };
  }, [claimId, enabled, clearWatch, stopSharing]);

  return { status, role, position, travellerOnline, sharing, message, startSharing, stopSharing };
}
