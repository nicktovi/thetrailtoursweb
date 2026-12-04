(function () {
  'use strict';

  const compassNeedle = document.getElementById('compassNeedle');
  const headingReading = document.getElementById('headingReading');
  const compassStatus = document.getElementById('compassStatus');
  const locationAccuracy = document.getElementById('locationAccuracy');
  const startCompassButton = document.getElementById('startCompass');
  const stopCompassButton = document.getElementById('stopCompass');
  const shareConsent = document.getElementById('shareConsent');
  const startSharingButton = document.getElementById('startSharing');
  const stopSharingButton = document.getElementById('stopSharing');
  const shareStatus = document.getElementById('shareStatus');
  const nearbyList = document.getElementById('nearbyList');
  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  let currentPosition = null;
  let deviceHeading = null;
  let watchId = null;
  let compassOn = false;
  let sharingOn = false;
  let sessionToken = null;
  let updateTimer = null;
  let updatePending = false;
  let latestPeers = [];

  function directionFor(degrees) {
    const normalized = ((degrees % 360) + 360) % 360;
    return directions[Math.round(normalized / 45) % directions.length];
  }

  function setStatus(element, message, isError) {
    element.textContent = message;
    element.classList.toggle('is-error', Boolean(isError));
  }

  function displayCompass() {
    const gpsHeading = currentPosition && Number.isFinite(currentPosition.coords.heading)
      ? currentPosition.coords.heading
      : null;
    const heading = deviceHeading === null ? gpsHeading : deviceHeading;

    if (heading === null) {
      headingReading.textContent = compassOn ? 'Heading unavailable' : 'Compass is off';
      if (compassNeedle) compassNeedle.setAttribute('transform', 'rotate(0 120 120)');
    } else {
      const normalized = ((heading % 360) + 360) % 360;
      headingReading.textContent = `Heading ${Math.round(normalized)}° ${directionFor(normalized)}`;
      if (compassNeedle) compassNeedle.setAttribute('transform', `rotate(${-normalized} 120 120)`);
    }

    if (currentPosition) {
      const accuracy = Math.round(currentPosition.coords.accuracy);
      locationAccuracy.textContent = `GPS accuracy: about ${accuracy} m`;
    } else {
      locationAccuracy.textContent = '';
    }

    renderPeers(latestPeers);
  }

  function handleOrientation(event) {
    if (Number.isFinite(event.webkitCompassHeading)) {
      deviceHeading = event.webkitCompassHeading;
    } else if ((event.absolute || event.type === 'deviceorientationabsolute') && Number.isFinite(event.alpha)) {
      deviceHeading = (360 - event.alpha) % 360;
    } else {
      return;
    }
    displayCompass();
  }

  async function enableOrientation() {
    const orientation = window.DeviceOrientationEvent;
    if (!orientation) return false;
    if (typeof orientation.requestPermission === 'function') {
      const permission = await orientation.requestPermission();
      if (permission !== 'granted') throw new Error('Compass permission was not granted.');
    }
    window.addEventListener('deviceorientation', handleOrientation, true);
    window.addEventListener('deviceorientationabsolute', handleOrientation, true);
    return true;
  }

  function getCurrentPosition() {
    if (!navigator.geolocation) {
      return Promise.reject(new Error('This browser does not support GPS location.'));
    }
    if (!window.isSecureContext) {
      return Promise.reject(new Error('GPS requires a secure HTTPS connection.'));
    }

    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        maximumAge: 5_000,
        timeout: 15_000
      });
    });
  }

  function handlePosition(position) {
    currentPosition = position;
    displayCompass();
  }

  function handlePositionError(error) {
    let message = 'Could not read your GPS location.';
    if (error.code === error.PERMISSION_DENIED) {
      message = 'Location permission was denied. Allow location access in your browser settings to use this tool.';
    } else if (error.code === error.POSITION_UNAVAILABLE) {
      message = 'GPS location is unavailable right now. Try again outdoors.';
    } else if (error.code === error.TIMEOUT) {
      message = 'GPS took too long to respond. Try again where the sky is clear.';
    }
    currentPosition = null;
    displayCompass();
    setStatus(compassStatus, message, true);
    if (sharingOn) {
      void stopSharing();
      setStatus(shareStatus, message, true);
    }
  }

  function startPositionWatch() {
    if (watchId !== null || !navigator.geolocation) return;
    watchId = navigator.geolocation.watchPosition(handlePosition, handlePositionError, {
      enableHighAccuracy: true,
      maximumAge: 5_000,
      timeout: 20_000
    });
  }

  function stopPositionWatch() {
    if (watchId === null || !navigator.geolocation) return;
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
    currentPosition = null;
    displayCompass();
  }

  function renderPeers(peers) {
    nearbyList.replaceChildren();
    if (!sharingOn) {
      const item = document.createElement('li');
      item.className = 'nearby-empty';
      item.textContent = 'No locations are shown while sharing is off.';
      nearbyList.append(item);
      return;
    }
    if (!peers.length) {
      const item = document.createElement('li');
      item.className = 'nearby-empty';
      item.textContent = 'No one is sharing within 5 km right now.';
      nearbyList.append(item);
      return;
    }

    peers.forEach(peer => {
      const item = document.createElement('li');
      item.className = 'nearby-person';
      const name = document.createElement('strong');
      name.textContent = `Trail user ${peer.id}`;
      const details = document.createElement('span');
      const bearing = Number(peer.bearingDegrees);
      const relativeBearing = deviceHeading === null ? bearing : bearing - deviceHeading;
      const roundedMeters = Number(peer.distanceMeters);
      const distance = roundedMeters >= 1_000
        ? `about ${(roundedMeters / 1_000).toFixed(1)} km`
        : `about ${roundedMeters} m`;
      const direction = directionFor(relativeBearing);
      details.textContent = `${distance} · ${direction}${deviceHeading === null ? ' from north' : ' from your facing direction'}`;
      item.append(name, details);
      nearbyList.append(item);
    });
  }

  async function callPresence(action, location, token, consent) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const payload = { action };
    if (location) {
      payload.latitude = location.coords.latitude;
      payload.longitude = location.coords.longitude;
    }
    if (consent) payload.consent = true;

    const response = await fetch('/api/trail-presence', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'The nearby location service could not be reached.');
    return result;
  }

  function updateSharingControls() {
    startSharingButton.disabled = sharingOn || !shareConsent.checked;
    stopSharingButton.hidden = !sharingOn;
    shareConsent.disabled = sharingOn;
    startSharingButton.hidden = sharingOn;
  }

  async function startCompass() {
    startCompassButton.disabled = true;
    try {
      let orientationAvailable = false;
      try {
        orientationAvailable = await enableOrientation();
      } catch {
        orientationAvailable = false;
      }
      const position = await getCurrentPosition();
      handlePosition(position);
      startPositionWatch();
      compassOn = true;
      startCompassButton.hidden = true;
      stopCompassButton.hidden = false;
      setStatus(
        compassStatus,
        orientationAvailable
          ? 'GPS compass is on. Keep the phone level for a steadier heading.'
          : 'GPS is on. Compass sensors are unavailable or permission was not granted; heading may appear when you move.',
        false
      );
      displayCompass();
    } catch (error) {
      setStatus(compassStatus, error.message, true);
    } finally {
      startCompassButton.disabled = false;
    }
  }

  function stopCompass() {
    compassOn = false;
    deviceHeading = null;
    window.removeEventListener('deviceorientation', handleOrientation, true);
    window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
    startCompassButton.hidden = false;
    stopCompassButton.hidden = true;
    if (!sharingOn) stopPositionWatch();
    setStatus(compassStatus, 'Compass is off. Your location is not being sent.', false);
    displayCompass();
  }

  async function startSharing() {
    if (!shareConsent.checked) {
      setStatus(shareStatus, 'Confirm the location-sharing notice before starting.', true);
      return;
    }
    startSharingButton.disabled = true;
    setStatus(shareStatus, 'Waiting for a GPS location…', false);
    try {
      const position = await getCurrentPosition();
      handlePosition(position);
      startPositionWatch();
      const result = await callPresence('start', position, null, true);
      if (!currentPosition) {
        await callPresence('stop', null, result.token, false);
        throw new Error('GPS location was lost. Sharing was not started.');
      }
      sessionToken = result.token;
      sharingOn = true;
      latestPeers = result.peers || [];
      updateSharingControls();
      setStatus(
        shareStatus,
        result.storage === 'local memory'
          ? 'Sharing is on for this local preview. Live sharing on the published site needs its location service configured.'
          : 'Sharing is on. Nearby active Trail users can see your approximate distance and direction.',
        false
      );
      renderPeers(latestPeers);
      updateTimer = window.setInterval(updateSharing, 15_000);
    } catch (error) {
      if (!compassOn && !sharingOn && watchId !== null) stopPositionWatch();
      setStatus(shareStatus, error.message, true);
    } finally {
      if (!sharingOn) startSharingButton.disabled = !shareConsent.checked;
    }
  }

  async function updateSharing() {
    if (!sharingOn || !sessionToken || !currentPosition || updatePending) return;
    updatePending = true;
    try {
      const result = await callPresence('update', currentPosition, sessionToken, false);
      latestPeers = result.peers || [];
      setStatus(shareStatus, 'Sharing is on. Nearby active Trail users can see your approximate distance and direction.', false);
      renderPeers(latestPeers);
    } catch (error) {
      setStatus(shareStatus, error.message, true);
      if (/session expired/i.test(error.message)) {
        sharingOn = false;
        sessionToken = null;
        if (updateTimer) window.clearInterval(updateTimer);
        updateTimer = null;
        shareConsent.checked = false;
        latestPeers = [];
        updateSharingControls();
        renderPeers(latestPeers);
        if (!compassOn) stopPositionWatch();
      }
    } finally {
      updatePending = false;
    }
  }

  async function stopSharing() {
    const token = sessionToken;
    sharingOn = false;
    sessionToken = null;
    if (updateTimer) window.clearInterval(updateTimer);
    updateTimer = null;
    latestPeers = [];
    shareConsent.checked = false;
    updateSharingControls();
    renderPeers(latestPeers);
    if (!compassOn) stopPositionWatch();
    setStatus(shareStatus, 'Sharing stopped on this device.', false);

    if (token) {
      try {
        await callPresence('stop', null, token, false);
      } catch {
        setStatus(shareStatus, 'Sharing stopped on this device. The last location will expire automatically if the service cannot be reached.', true);
      }
    }
  }

  shareConsent.addEventListener('change', () => {
    startSharingButton.disabled = sharingOn || !shareConsent.checked;
    if (shareConsent.checked) {
      setStatus(shareStatus, 'Sharing is still off. Start it when you are ready.', false);
    }
  });
  startCompassButton.addEventListener('click', startCompass);
  stopCompassButton.addEventListener('click', stopCompass);
  startSharingButton.addEventListener('click', startSharing);
  stopSharingButton.addEventListener('click', stopSharing);
})();
