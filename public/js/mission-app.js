(function () {
    const { useCallback, useEffect, useMemo, useState } = React;

    const CATEGORY_ORDER = ['plane', 'helicopter', 'vehicle', 'ship', 'static'];

    function dist2DM(p1, p2) {
        if (
            !p1 ||
            !p2 ||
            typeof p1.x !== 'number' ||
            typeof p1.y !== 'number' ||
            typeof p2.x !== 'number' ||
            typeof p2.y !== 'number'
        ) {
            return null;
        }

        const dx = p1.x - p2.x;
        const dy = p1.y - p2.y;
        return Math.sqrt(dx * dx + dy * dy);
    }

    function normalizeSteerpoints(route) {
        if (!route || !route.points || typeof route.points !== 'object') {
            return [];
        }

        const points = Object.entries(route.points)
            .map(([pointKey, pointData]) => {
                const numericIndex = Number(pointKey);
                const order = Number.isFinite(numericIndex) ? numericIndex : Number.MAX_SAFE_INTEGER;

                return {
                    id: pointKey,
                    index: order,
                    name: pointData?.name || `WP ${pointKey}`,
                    type: pointData?.type ?? null,
                    action: pointData?.action ?? null,
                    alt: typeof pointData?.alt === 'number' ? pointData.alt : null,
                    altType: pointData?.alt_type ?? null,
                    speed: typeof pointData?.speed === 'number' ? pointData.speed : null,
                    eta: typeof pointData?.ETA === 'number' ? pointData.ETA : null,
                    x: typeof pointData?.x === 'number' ? pointData.x : null,
                    y: typeof pointData?.y === 'number' ? pointData.y : null,
                    distanceFromPrevious: null,
                };
            })
            .sort((a, b) => a.index - b.index);

        for (let i = 1; i < points.length; i += 1) {
            const current = points[i];
            const previous = points[i - 1];

            current.distanceFromPrevious = dist2DM(current, previous);
        }

        const trimmed = points.slice(1);
        if (trimmed.length > 0) {
            trimmed[0].distanceFromPrevious = 0;
        }

        return trimmed;
    }

    function extractGroups(mission) {
        if (!mission || !mission.mission_data_completo) {
            return [];
        }

        const groups = [];

        Object.entries(mission.mission_data_completo).forEach(([countryKey, countryData]) => {
            const countryName = countryData?.name ?? `Country ${countryKey}`;

            CATEGORY_ORDER.forEach((category) => {
                const categoryData = countryData?.[category];
                if (!categoryData || !categoryData.group) {
                    return;
                }

                Object.entries(categoryData.group).forEach(([groupKey, groupData]) => {
                    const groupId = [countryKey, category, groupKey].join('|');
                    const steerpoints = normalizeSteerpoints(groupData.route);
                    const sharedRadios = deriveSharedRadiosFromUnits(groupData.units ?? null);
                    const units = groupData.units
                        ? Object.entries(groupData.units).map(([unitKey, unitData]) => ({
                              id: [groupId, unitKey].join('|'),
                              unitKey,
                              steerpoints,
                              ...unitData,
                          }))
                        : [];

                    groups.push({
                        id: groupId,
                        key: groupKey,
                        name: groupData.name ?? `${category} ${groupKey}`,
                        category,
                        countryKey,
                        countryName,
                        steerpoints,
                        sharedRadios,
                        units,
                        data: groupData,
                    });
                });
            });
        });

        groups.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

        return groups;
    }

    function formatLabel(text) {
        return text
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (letter) => letter.toUpperCase());
    }

    function formatValue(value) {
        if (value === null || value === undefined) {
            return '—';
        }

        if (typeof value === 'object') {
            try {
                return JSON.stringify(value, null, 2);
            } catch (error) {
                return String(value);
            }
        }

        return String(value);
    }

    function formatDuration(seconds) {
        if (typeof seconds !== 'number' || Number.isNaN(seconds)) {
            return '—';
        }

        const totalSeconds = Math.max(0, Math.floor(seconds));
        const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
        const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
        const secs = String(totalSeconds % 60).padStart(2, '0');
        return `${hours}:${minutes}:${secs}`;
    }

    function formatClockTime(seconds) {
        if (typeof seconds !== 'number' || Number.isNaN(seconds)) {
            return '—';
        }

        const totalSeconds = Math.floor(seconds);
        const normalized = ((totalSeconds % 86400) + 86400) % 86400;
        const hours = String(Math.floor(normalized / 3600)).padStart(2, '0');
        const minutes = String(Math.floor((normalized % 3600) / 60)).padStart(2, '0');
        const secs = String(normalized % 60).padStart(2, '0');
        return `${hours}:${minutes}:${secs}`;
    }

    function formatDistance(distanceValue) {
        if (typeof distanceValue !== 'number' || Number.isNaN(distanceValue)) {
            return '—';
        }

        const statuteMiles = distanceValue * 0.000539957;
        const rounded = Math.round(statuteMiles);
        return `${rounded} mi`;
    }

    function formatAltitude(meters) {
        if (typeof meters !== 'number' || Number.isNaN(meters)) {
            return '—';
        }

        const feet = meters * 3.28084;
        return `${Math.round(feet)} ft`;
    }

    function formatSpeed(mps) {
        if (typeof mps !== 'number' || Number.isNaN(mps)) {
            return '—';
        }

        const knots = mps * 1.94384449;
        if (knots < 10) {
            return `${knots.toFixed(1)} kt`;
        }

        return `${Math.round(knots)} kt`;
    }

    function formatFrequency(value) {
        if (typeof value !== 'number' || Number.isNaN(value)) {
            return String(value);
        }

        if (Number.isInteger(value)) {
            return `${value}`;
        }

        return value.toFixed(2).replace(/\.00$/, '');
    }

    function deriveSharedRadiosFromUnits(unitsSource) {
        if (!unitsSource || typeof unitsSource !== 'object') {
            return null;
        }

        const unitsArray = Array.isArray(unitsSource) ? unitsSource : Object.values(unitsSource);
        if (!Array.isArray(unitsArray) || unitsArray.length === 0) {
            return null;
        }

        const normalizeChannels = (entry) => {
            if (!entry || typeof entry.channels !== 'object') {
                return null;
            }

            const channels = Object.entries(entry.channels)
                .map(([channel, frequency]) => {
                    const numericFrequency =
                        typeof frequency === 'number'
                            ? frequency
                            : typeof frequency === 'string'
                            ? Number(frequency)
                            : NaN;

                    if (!Number.isFinite(numericFrequency)) {
                        return null;
                    }

                    return {
                        channel: String(channel),
                        frequency: numericFrequency,
                    };
                })
                .filter(Boolean);

            return channels.length > 0 ? channels : null;
        };

        for (let i = 0; i < unitsArray.length; i += 1) {
            const unit = unitsArray[i];
            if (!unit || typeof unit !== 'object') {
                continue;
            }

            const radioData = unit.Radio || unit.radio || null;
            if (!radioData || typeof radioData !== 'object') {
                continue;
            }

            const com1 = normalizeChannels(radioData['1']);
            const com2 = normalizeChannels(radioData['2']);

            const result = {};
            if (com1) {
                result.com1 = com1;
            }
            if (com2) {
                result.com2 = com2;
            }

            if (Object.keys(result).length > 0) {
                return result;
            }
        }

        return null;
    }

    function renderRadioChannels(radioInfo, options = {}) {
        const { editable = false, radioNotes = {}, onNoteChange } = options;

        if (!radioInfo || typeof radioInfo !== 'object') {
            return React.createElement('div', { className: 'detail-value' }, 'Nessuna radio trovata');
        }

        const entries = Object.entries(radioInfo).filter(
            ([, channels]) => Array.isArray(channels) && channels.length > 0
        );

        if (entries.length === 0) {
            return React.createElement('div', { className: 'detail-value' }, 'Nessuna radio trovata');
        }

        entries.sort((a, b) => {
            const order = { com1: 0, com2: 1 };
            const orderA = order[a[0]] ?? 2;
            const orderB = order[b[0]] ?? 2;

            if (orderA !== orderB) {
                return orderA - orderB;
            }

            return a[0].localeCompare(b[0], 'it', { sensitivity: 'base' });
        });

        const noteMap = radioNotes && typeof radioNotes === 'object' ? radioNotes : {};

        const blocks = entries.map(([radioKey, channels]) => {
            return React.createElement(
                'div',
                { key: radioKey, className: 'comm-block' },
                React.createElement('div', { className: 'comm-title' }, radioKey.toUpperCase()),
                React.createElement(
                    'div',
                    { className: 'comm-list' },
                    channels.map(({ channel, frequency }) => {
                        const channelKey = channel !== null && channel !== undefined ? String(channel) : '';
                        const frequencyLabel = `${formatFrequency(frequency)} MHz`;
                        const radioNotesForKey =
                            noteMap[radioKey] && typeof noteMap[radioKey] === 'object' ? noteMap[radioKey] : {};
                        const noteValue = radioNotesForKey[channelKey] ?? '';

                        let noteElement = null;
                        if (editable) {
                            noteElement = React.createElement('input', {
                                type: 'text',
                                className: 'comm-note-input',
                                placeholder: 'Annotazione',
                                value: noteValue,
                                onChange: (event) => {
                                    if (typeof onNoteChange === 'function') {
                                        onNoteChange(radioKey, channelKey, event.target.value);
                                    }
                                },
                            });
                        } else if (isNonEmptyString(noteValue)) {
                            noteElement = React.createElement('div', { className: 'comm-note-text' }, noteValue);
                        } else {
                            noteElement = React.createElement('div', { className: 'comm-note-empty' }, 'Nessuna nota');
                        }

                        return React.createElement(
                            'div',
                            { key: channelKey || `${radioKey}-${frequencyLabel}`, className: 'comm-item' },
                            React.createElement(
                                'div',
                                { className: 'comm-item-header' },
                                React.createElement(
                                    'span',
                                    { className: 'comm-channel' },
                                    `CH ${channelKey !== '' ? channelKey : '—'}`
                                ),
                                React.createElement('span', { className: 'comm-frequency' }, frequencyLabel)
                            ),
                            noteElement
                        );
                    })
                )
            );
        });

        return React.createElement('div', { className: 'comm-container' }, blocks);
    }

    function renderSteerpoints(points, missionStartSeconds) {
        if (!Array.isArray(points) || points.length === 0) {
            return React.createElement('div', { className: 'detail-value' }, 'Nessun punto rotta');
        }

        return React.createElement(
            'div',
            { className: 'steerpoints' },
            points.map((point, index) =>
                React.createElement(
                    'div',
                    { key: point.id ?? index, className: 'steerpoint' },
                    React.createElement(
                        'div',
                        { className: 'steerpoint-title' },
                        `${index + 1}. ${point.name ?? `Waypoint ${index + 1}`}`
                    ),
                    React.createElement(
                        'div',
                        { className: 'steerpoint-meta' },
                        [
                            point.type && React.createElement('span', { key: 'type' }, point.type),
                            point.action && React.createElement('span', { key: 'action' }, point.action),
                            point.alt !== null &&
                                React.createElement('span', { key: 'alt' }, `ALT ${formatAltitude(point.alt)}`),
                            point.speed !== null &&
                                React.createElement('span', { key: 'speed' }, `SPD ${formatSpeed(point.speed)}`),
                            point.altType &&
                                React.createElement('span', { key: 'altType' }, point.altType.toUpperCase()),
                            point.distanceFromPrevious !== null &&
                                React.createElement(
                                    'span',
                                        { key: 'distance' },
                                        `Δ ${formatDistance(point.distanceFromPrevious)}`
                                    ),
                            ].filter(Boolean)
                    ),
                    (point.x !== null || point.y !== null) &&
                        React.createElement(
                            'div',
                            { className: 'steerpoint-coords' },
                            `X: ${point.x !== null ? Math.round(point.x) : '—'} | Y: ${
                                point.y !== null ? Math.round(point.y) : '—'
                            }`
                        ),
                    (function () {
                        const etaSeconds = typeof point.eta === 'number' ? point.eta : null;
                        const startSeconds = typeof missionStartSeconds === 'number' ? missionStartSeconds : null;
                        const totSeconds =
                            etaSeconds !== null && startSeconds !== null ? startSeconds + etaSeconds : null;

                        if (totSeconds !== null) {
                            return React.createElement(
                                'div',
                                { className: 'steerpoint-time' },
                                `TIME: ${formatClockTime(totSeconds)}`
                            );
                        }

                        if (etaSeconds !== null) {
                            return React.createElement(
                                'div',
                                { className: 'steerpoint-time' },
                                `ETA: ${formatDuration(etaSeconds)}`
                            );
                        }

                        return null;
                    })()
                )
            )
        );
    }

    function isNonEmptyString(value) {
        return typeof value === 'string' && value.trim() !== '';
    }

    function normalizeRadioNotesForState(value) {
        if (value === null || value === undefined) {
            return {};
        }

        if (typeof value !== 'object') {
            return {};
        }

        const result = {};

        Object.entries(value).forEach(([radioKey, channels]) => {
            if (!channels || typeof channels !== 'object') {
                return;
            }

            const cleanedChannels = {};
            Object.entries(channels).forEach(([channel, note]) => {
                if (typeof note === 'string') {
                    cleanedChannels[String(channel)] = note;
                } else if (typeof note === 'number') {
                    cleanedChannels[String(channel)] = String(note);
                }
            });

            if (Object.keys(cleanedChannels).length > 0) {
                result[String(radioKey)] = cleanedChannels;
            }
        });

        return result;
    }

    function buildRadioNotesPayload(notes) {
        if (!notes || typeof notes !== 'object') {
            return null;
        }

        const result = {};

        Object.entries(notes).forEach(([radioKey, channels]) => {
            if (!channels || typeof channels !== 'object') {
                return;
            }

            const cleanedChannels = {};
            Object.entries(channels).forEach(([channel, note]) => {
                if (!isNonEmptyString(note)) {
                    return;
                }

                cleanedChannels[String(channel)] = note.trim();
            });

            if (Object.keys(cleanedChannels).length > 0) {
                result[String(radioKey)] = cleanedChannels;
            }
        });

        return Object.keys(result).length > 0 ? result : null;
    }

    function normalizeSavedGroupEntry(group) {
        if (!group || typeof group !== 'object') {
            return null;
        }

        const rawId = group.id ?? group.group_id ?? group.key ?? null;
        if (rawId === null || rawId === undefined || String(rawId) === '') {
            return null;
        }

        const savedSharedRadios = group.sharedRadios ?? group.shared_radios ?? group.radios ?? null;
        let resolvedSharedRadios =
            savedSharedRadios && typeof savedSharedRadios === 'object' ? savedSharedRadios : null;

        if (!resolvedSharedRadios) {
            resolvedSharedRadios = deriveSharedRadiosFromUnits(group.units ?? null);
        }

        const normalized = {
            ...group,
            id: String(rawId),
            name: group.name ?? `Group ${rawId}`,
            category: group.category ?? group.type ?? '',
            countryName: group.countryName ?? group.country?.name ?? '',
            countryKey: group.countryKey ?? group.country?.key ?? '',
            sharedRadios: resolvedSharedRadios,
            steerpoints: Array.isArray(group.steerpoints) ? group.steerpoints : [],
            units: Array.isArray(group.units) ? group.units : [],
            package: group.package ?? null,
            radio_notes: group.radio_notes ?? group.radioNotes ?? null,
            tot: group.tot ?? null,
            airports: group.airports ?? null,
        };

        if (!normalized.data || typeof normalized.data !== 'object') {
            normalized.data = {};
        }

        if (normalized.task === undefined && normalized.data.task !== undefined) {
            normalized.task = normalized.data.task;
        } else if (normalized.task !== undefined && normalized.data.task === undefined) {
            normalized.data.task = normalized.task;
        }

        return normalized;
    }

    function normalizeSavedGroups(groups) {
        if (!Array.isArray(groups)) {
            return null;
        }

        const normalized = groups
            .map(normalizeSavedGroupEntry)
            .filter((entry) => entry !== null);

        return normalized.length > 0 ? normalized : null;
    }

    function normalizeAirportMeta(value) {
        if (value === null || value === undefined) {
            return null;
        }

        if (typeof value !== 'object') {
            const scalarId = String(value);
            if (scalarId === '') {
                return null;
            }
            return {
                id: scalarId,
                name: null,
                dcs_code: null,
            };
        }

        const idCandidate =
            value.id ??
            value.code ??
            value.dcs_code ??
            (typeof value.identifier === 'string' ? value.identifier : null);

        if (idCandidate === null || idCandidate === undefined || idCandidate === '') {
            return null;
        }

        return {
            id: String(idCandidate),
            name: typeof value.name === 'string' ? value.name : null,
            dcs_code:
                value.dcs_code !== undefined && value.dcs_code !== null
                    ? String(value.dcs_code)
                    : value.code !== undefined && value.code !== null
                    ? String(value.code)
                    : null,
        };
    }

    function createDefaultGroupMetadata(existing) {
        const existingAirports = existing && typeof existing.airports === 'object' ? existing.airports : {};

        const airportsMeta = {
            departure: normalizeAirportMeta(existingAirports?.departure) ?? null,
            arrival: normalizeAirportMeta(existingAirports?.arrival) ?? null,
            alternate: normalizeAirportMeta(existingAirports?.alternate) ?? null,
            arrivalSameAsDeparture: Boolean(existingAirports?.arrivalSameAsDeparture ?? false),
        };

        if (airportsMeta.arrivalSameAsDeparture && !airportsMeta.arrival && airportsMeta.departure) {
            airportsMeta.arrival = airportsMeta.departure;
        }

        return {
            package: typeof existing?.package === 'string' ? existing.package : '',
            radioNotes:
                existing && typeof existing.radioNotes === 'object' && existing.radioNotes !== null
                    ? existing.radioNotes
                    : {},
            totWaypointId:
                existing && typeof existing.totWaypointId === 'string'
                    ? existing.totWaypointId
                    : existing?.totWaypointId != null
                    ? String(existing.totWaypointId)
                    : null,
            totMissionTime:
                existing && typeof existing.totMissionTime === 'string' && existing.totMissionTime.trim() !== ''
                    ? existing.totMissionTime.trim()
                    : null,
            totWaypointName:
                existing && typeof existing.totWaypointName === 'string' && existing.totWaypointName.trim() !== ''
                    ? existing.totWaypointName.trim()
                    : null,
            airports: airportsMeta,
        };
    }

    function hasGroupMetadataContent(metadata) {
        if (!metadata) {
            return false;
        }

        const hasPackage = isNonEmptyString(metadata.package);
        const hasNotes =
            metadata.radioNotes && typeof metadata.radioNotes === 'object'
                ? Object.keys(metadata.radioNotes).length > 0
                : false;
        const hasTot = metadata.totWaypointId !== null && metadata.totWaypointId !== undefined;
        const airportsMeta = metadata.airports;
        const hasAirports =
            airportsMeta &&
            typeof airportsMeta === 'object' &&
            ((airportsMeta.departure && airportsMeta.departure.id) ||
                (airportsMeta.arrival && airportsMeta.arrival.id) ||
                (airportsMeta.alternate && airportsMeta.alternate.id));

        return hasPackage || hasNotes || hasTot || hasAirports;
    }

    function getSteerpointIdentifier(steerpoint, fallbackIndex) {
        if (!steerpoint || typeof steerpoint !== 'object') {
            return '';
        }

        if (steerpoint.id !== undefined && steerpoint.id !== null && steerpoint.id !== '') {
            return String(steerpoint.id);
        }

        if (steerpoint.index !== undefined && steerpoint.index !== null) {
            return String(steerpoint.index);
        }

        if (typeof fallbackIndex === 'number') {
            return String(fallbackIndex);
        }

        return '';
    }

    function findSteerpointByIdentifier(steerpoints, identifier) {
        if (!Array.isArray(steerpoints) || identifier === null || identifier === undefined) {
            return null;
        }

        const stringId = String(identifier);

        return (
            steerpoints.find((steerpoint) => {
                const candidateId = getSteerpointIdentifier(steerpoint);
                return candidateId !== '' && candidateId === stringId;
            }) ?? null
        );
    }

    function computeSteerpointMissionTime(steerpoint, missionStartSeconds) {
        if (!steerpoint || typeof steerpoint !== 'object') {
            return null;
        }

        const directMissionTime =
            typeof steerpoint.mission_time === 'string' && steerpoint.mission_time.trim() !== ''
                ? steerpoint.mission_time.trim()
                : null;
        if (directMissionTime) {
            return directMissionTime;
        }

        const etaSeconds = typeof steerpoint.eta === 'number' ? steerpoint.eta : null;
        if (etaSeconds !== null) {
            if (typeof missionStartSeconds === 'number' && Number.isFinite(missionStartSeconds)) {
                return formatClockTime(missionStartSeconds + etaSeconds);
            }

            return formatDuration(etaSeconds);
        }

        return null;
    }

    function MissionApp() {
        const [mission, setMission] = useState(null);
        const [missionLoading, setMissionLoading] = useState(false);
        const [missionError, setMissionError] = useState(null);
        const [missionSource, setMissionSource] = useState(null);
        const [selectedGroupId, setSelectedGroupId] = useState(null);
        const [selectedUnitId, setSelectedUnitId] = useState(null);
        const [searchTerm, setSearchTerm] = useState('');
        const [exporting, setExporting] = useState(false);
        const [exportError, setExportError] = useState(null);
        const [mixes, setMixes] = useState([]);
        const [mixesLoading, setMixesLoading] = useState(false);
        const [mixesError, setMixesError] = useState(null);
        const [selectedMixId, setSelectedMixId] = useState(null);
        const [selectedGroupIdsForMix, setSelectedGroupIdsForMix] = useState([]);
        const [mixName, setMixName] = useState('');
        const [savingMix, setSavingMix] = useState(false);
        const [saveMixError, setSaveMixError] = useState(null);
        const [saveMixSuccess, setSaveMixSuccess] = useState(null);
        const [groupMetadata, setGroupMetadata] = useState({});
        const [selectedMixDetail, setSelectedMixDetail] = useState(null);
        const [selectedMixDetailLoading, setSelectedMixDetailLoading] = useState(false);
        const [selectedMixDetailError, setSelectedMixDetailError] = useState(null);
        const [airports, setAirports] = useState([]);
        const [airportsLoading, setAirportsLoading] = useState(false);
        const [airportsError, setAirportsError] = useState(null);
        const [missionRoe, setMissionRoe] = useState('');
        const [missionThreats, setMissionThreats] = useState('');
        const [overrideGroups, setOverrideGroups] = useState(null);

        const airportsMap = useMemo(() => {
            const map = new Map();
            airports.forEach((airport) => {
                if (airport && airport.id !== null && airport.id !== undefined) {
                    map.set(String(airport.id), airport);
                }
            });
            return map;
        }, [airports]);

        const initializeMission = useCallback((data, sourceLabel, options = {}) => {
            const { preserveMixSelection = false, presetGroups = null } = options;

            setMission(data);
            setMissionSource(sourceLabel);
            setMissionError(null);
            setSelectedGroupId(null);
            setSelectedUnitId(null);
            setSelectedGroupIdsForMix([]);
            setGroupMetadata({});
            setSearchTerm('');
            setSaveMixError(null);
            setSaveMixSuccess(null);
            setExportError(null);
            setExporting(false);
            const normalizedPresetGroups = normalizeSavedGroups(presetGroups);
            setOverrideGroups(normalizedPresetGroups);

            if (!preserveMixSelection) {
                setSelectedMixId(null);
                setSelectedMixDetail(null);
                setSelectedMixDetailError(null);
                setMixName('');
            }

            const deriveField = (payloadValue, processedValue) => {
                if (typeof payloadValue === 'string' && payloadValue.trim() !== '') {
                    return payloadValue.trim();
                }

                if (typeof processedValue === 'string' && processedValue.trim() !== '') {
                    return processedValue.trim();
                }

                return '';
            };

            setMissionRoe(deriveField(data?.roe, data?.processed_mission?.roe));
            setMissionThreats(deriveField(data?.threats, data?.processed_mission?.threats));
        }, []);

        const resetMissionSelection = useCallback(() => {
            setMission(null);
            setMissionSource(null);
            setMissionError(null);
            setMissionLoading(false);
            setSelectedGroupId(null);
            setSelectedUnitId(null);
            setSelectedGroupIdsForMix([]);
            setGroupMetadata({});
            setSelectedMixId(null);
            setMixName('');
            setMissionRoe('');
            setMissionThreats('');
            setSelectedMixDetail(null);
            setSelectedMixDetailError(null);
            setSaveMixError(null);
            setSaveMixSuccess(null);
            setExportError(null);
            setExporting(false);
            setSearchTerm('');
            setOverrideGroups(null);
        }, []);

        const loadMissionFromServer = useCallback(async () => {
            setMissionLoading(true);
            setMissionError(null);
            try {
                const response = await fetch('/api/mission');
                if (!response.ok) {
                    throw new Error(`Errore ${response.status}: impossibile caricare mission.json`);
                }

                const json = await response.json();
                initializeMission(json, 'Missione da server');
            } catch (err) {
                setMissionError(err instanceof Error ? err.message : 'Errore sconosciuto');
            } finally {
                setMissionLoading(false);
            }
        }, [initializeMission]);

        const handleMissionFileUpload = useCallback(
            (event) => {
                const file = event.target.files && event.target.files[0];
                if (!file) {
                    return;
                }

                setMissionLoading(true);
                setMissionError(null);

                const reader = new FileReader();
                reader.onload = () => {
                    try {
                        const text = typeof reader.result === 'string' ? reader.result : '';
                        const parsed = JSON.parse(text);
                        initializeMission(parsed, file.name || 'Missione caricata');
                    } catch (err) {
                        setMissionError('Il file selezionato non contiene un JSON valido.');
                    } finally {
                        setMissionLoading(false);
                    }
                };
                reader.onerror = () => {
                    setMissionError('Errore nella lettura del file selezionato.');
                    setMissionLoading(false);
                };

                reader.readAsText(file);
                event.target.value = '';
            },
            [initializeMission]
        );

        const loadMixDetail = useCallback(
            async (mixId, { initializeFromPayload = false } = {}) => {
                if (mixId === null || mixId === undefined) {
                    return;
                }

                const encodedId = encodeURIComponent(mixId);

                setSelectedMixDetailLoading(true);
                setSelectedMixDetailError(null);

                try {
                    const response = await fetch(`/api/mixes/${encodedId}`);
                    if (!response.ok) {
                        const message = `Errore ${response.status}: impossibile recuperare i dettagli della mix`;
                        throw new Error(message);
                    }

                    const data = await response.json();
                    const mix = data && typeof data === 'object' ? data.mix ?? null : null;
                    if (!mix) {
                        throw new Error('Risposta inattesa dal server durante il caricamento della mix.');
                    }

                    const missionPayload = (mix.payload && typeof mix.payload === 'object' ? mix.payload.mission : null) || {};
                    const payloadGroupsRaw = Array.isArray(mix.payload?.groups) ? mix.payload.groups : [];
                    const normalizedPresetGroups = normalizeSavedGroups(payloadGroupsRaw);

                    if (initializeFromPayload && mix.payload && typeof mix.payload === 'object') {
                        const missionData = {
                            ...missionPayload,
                            nome_missione:
                                (missionPayload && missionPayload.nome_missione) ??
                                mix.mission_name ??
                                mission?.nome_missione ??
                                null,
                            mission_name:
                                (missionPayload && missionPayload.mission_name) ??
                                mix.mission_name ??
                                null,
                            teatro:
                                (missionPayload && missionPayload.teatro) ??
                                mix.mission_theatre ??
                                mission?.teatro ??
                                null,
                            mission_date:
                                (missionPayload && missionPayload.mission_date) ??
                                mix.missionDate ??
                                mission?.mission_date ??
                                null,
                        };

                        initializeMission(
                            missionData,
                            mix.name ? `Mix: ${mix.name}` : 'Mix salvata',
                            {
                                preserveMixSelection: true,
                                presetGroups: normalizedPresetGroups,
                            }
                        );
                    }

                    setSelectedMixDetail(mix);

                    setMissionRoe(
                        typeof missionPayload.roe === 'string' && missionPayload.roe.trim() !== ''
                            ? missionPayload.roe
                            : ''
                    );
                    setMissionThreats(
                        typeof missionPayload.threats === 'string' && missionPayload.threats.trim() !== ''
                            ? missionPayload.threats
                            : ''
                    );

                    const mixGroupIds = Array.isArray(mix.group_ids)
                        ? mix.group_ids.map((value) => String(value))
                        : [];

                    setSelectedGroupIdsForMix(mixGroupIds);

                    if (typeof mix.name === 'string') {
                        setMixName(mix.name);
                    }

                    setGroupMetadata((prev) => {
                        const next = { ...prev };
                        const seenInPayload = new Set();

                        payloadGroupsRaw.forEach((group) => {
                            if (!group || typeof group !== 'object') {
                                return;
                            }

                            const rawId = group.id ?? null;
                            if (rawId === null || rawId === undefined) {
                                return;
                            }

                            const groupId = String(rawId);
                            seenInPayload.add(groupId);

                            const packageValue = typeof group.package === 'string' ? group.package : '';
                            const radioNotes = normalizeRadioNotesForState(
                                group.radio_notes ?? group.radioNotes ?? {}
                            );

                            const totRaw = group.tot ?? group.TOT ?? null;
                            let totWaypointId = null;
                            let totMissionTime = null;
                            let totWaypointName = null;

                            if (totRaw && typeof totRaw === 'object') {
                                const rawWaypointId = totRaw.waypoint_id ?? totRaw.waypointId ?? null;
                                if (rawWaypointId !== null && rawWaypointId !== undefined && String(rawWaypointId) !== '') {
                                    totWaypointId = String(rawWaypointId);
                                }

                                const rawMissionTime = totRaw.mission_time ?? totRaw.missionTime ?? null;
                                if (isNonEmptyString(rawMissionTime)) {
                                    totMissionTime = String(rawMissionTime).trim();
                                }

                                const rawWaypointName = totRaw.waypoint_name ?? totRaw.waypointName ?? null;
                                if (isNonEmptyString(rawWaypointName)) {
                                    totWaypointName = String(rawWaypointName).trim();
                                }
                            }

                            const nextEntry = createDefaultGroupMetadata(next[groupId]);
                            nextEntry.package = packageValue;
                            nextEntry.radioNotes = radioNotes;
                            nextEntry.totWaypointId = totWaypointId;
                            nextEntry.totMissionTime = totMissionTime;
                            nextEntry.totWaypointName = totWaypointName;

                            const airportsRaw = group.airports ?? group.Airports ?? null;
                            if (airportsRaw && typeof airportsRaw === 'object') {
                                const departureMeta = normalizeAirportMeta(airportsRaw.departure);
                                const arrivalMeta = normalizeAirportMeta(airportsRaw.arrival);
                                const alternateMeta = normalizeAirportMeta(airportsRaw.alternate);
                                const arrivalSame = Boolean(
                                    airportsRaw.arrival_same_as_departure ?? airportsRaw.arrivalSameAsDeparture ?? false
                                );

                                nextEntry.airports = {
                                    departure: departureMeta,
                                    arrival: arrivalSame && departureMeta ? { ...departureMeta } : arrivalMeta,
                                    alternate: alternateMeta,
                                    arrivalSameAsDeparture: arrivalSame,
                                };
                            }

                            if (hasGroupMetadataContent(nextEntry)) {
                                next[groupId] = nextEntry;
                            } else {
                                delete next[groupId];
                            }
                        });

                        mixGroupIds.forEach((groupId) => {
                            if (!seenInPayload.has(groupId) && Object.prototype.hasOwnProperty.call(next, groupId)) {
                                delete next[groupId];
                            }
                        });

                        return next;
                    });
                } catch (err) {
                    setSelectedMixDetail(null);
                    setSelectedMixDetailError(err instanceof Error ? err.message : 'Errore durante il caricamento.');
                } finally {
                    setSelectedMixDetailLoading(false);
                }
            },
            [initializeMission, mission]
        );

        const handleMixLoadFromSelection = useCallback(
            async (mix) => {
                if (!mix) {
                    return;
                }

                setMissionLoading(true);
                setMissionError(null);
                setSelectedMixId(mix.id);
                setMixName(typeof mix.name === 'string' ? mix.name : '');

                try {
                    await loadMixDetail(mix.id, { initializeFromPayload: true });
                } catch (err) {
                    setMissionError(err instanceof Error ? err.message : 'Errore durante il caricamento della mix.');
                } finally {
                    setMissionLoading(false);
                }
            },
            [loadMixDetail]
        );

        const removeGroupMetadata = useCallback((groupId) => {
            const stringId = String(groupId);
            setGroupMetadata((prev) => {
                if (!Object.prototype.hasOwnProperty.call(prev, stringId)) {
                    return prev;
                }

                const { [stringId]: _removed, ...rest } = prev;
                return rest;
            });
        }, []);

        const handlePackageChange = useCallback((groupId, value) => {
            const stringId = String(groupId);
            setGroupMetadata((prev) => {
                const previous = createDefaultGroupMetadata(prev[stringId]);
                const nextEntry = {
                    ...previous,
                    package: value,
                };

                if (!hasGroupMetadataContent(nextEntry)) {
                    const { [stringId]: _removed, ...rest } = prev;
                    return rest;
                }

                return {
                    ...prev,
                    [stringId]: nextEntry,
                };
            });
        }, []);

        const handleRadioNoteChange = useCallback((groupId, radioKey, channel, value) => {
            const stringId = String(groupId);
            const normalizedRadioKey = String(radioKey);
            const channelKey = String(channel);

            setGroupMetadata((prev) => {
                const previous = createDefaultGroupMetadata(prev[stringId]);
                const nextNotes =
                    previous.radioNotes && typeof previous.radioNotes === 'object'
                        ? { ...previous.radioNotes }
                        : {};

                const radioNotesForKey =
                    nextNotes[normalizedRadioKey] && typeof nextNotes[normalizedRadioKey] === 'object'
                        ? { ...nextNotes[normalizedRadioKey] }
                        : {};

                if (isNonEmptyString(value)) {
                    radioNotesForKey[channelKey] = value;
                } else {
                    delete radioNotesForKey[channelKey];
                }

                if (Object.keys(radioNotesForKey).length > 0) {
                    nextNotes[normalizedRadioKey] = radioNotesForKey;
                } else {
                    delete nextNotes[normalizedRadioKey];
                }

                const nextEntry = {
                    ...previous,
                    radioNotes: nextNotes,
                };

                if (!hasGroupMetadataContent(nextEntry)) {
                    const { [stringId]: _removed, ...rest } = prev;
                    return rest;
                }

                return {
                    ...prev,
                    [stringId]: nextEntry,
                };
            });
        }, []);

        const updateGroupAirports = useCallback((groupId, updater) => {
            const stringId = String(groupId);

            setGroupMetadata((prev) => {
                const previous = createDefaultGroupMetadata(prev[stringId]);
                const currentAirports = previous.airports ?? {
                    departure: null,
                    arrival: null,
                    alternate: null,
                    arrivalSameAsDeparture: false,
                };

                const nextAirports = {
                    departure: currentAirports.departure,
                    arrival: currentAirports.arrival,
                    alternate: currentAirports.alternate,
                    arrivalSameAsDeparture: Boolean(currentAirports.arrivalSameAsDeparture),
                };

                updater(nextAirports);

                const normalizedDeparture = normalizeAirportMeta(nextAirports.departure);
                const normalizedArrival = normalizeAirportMeta(nextAirports.arrival);
                const normalizedAlternate = normalizeAirportMeta(nextAirports.alternate);

                nextAirports.departure = normalizedDeparture;
                nextAirports.alternate = normalizedAlternate;

                if (nextAirports.arrivalSameAsDeparture) {
                    nextAirports.arrival = normalizedDeparture ? { ...normalizedDeparture } : null;
                } else {
                    nextAirports.arrival = normalizedArrival;
                }

                const nextEntry = {
                    ...previous,
                    airports: nextAirports,
                };

                if (!hasGroupMetadataContent(nextEntry)) {
                    const { [stringId]: _removed, ...rest } = prev;
                    return rest;
                }

                return {
                    ...prev,
                    [stringId]: nextEntry,
                };
            });
        }, []);

        const resolveAirportOption = useCallback(
            (airportId) => {
                if (!airportId) {
                    return null;
                }

                const entry = airportsMap.get(String(airportId));
                if (!entry) {
                    return {
                        id: String(airportId),
                        name: null,
                        dcs_code: null,
                    };
                }

                return {
                    id: String(entry.id),
                    name: entry.name ?? null,
                    dcs_code: entry.dcs_code ?? null,
                    tacan: entry.tacan ?? null,
                    runways: Array.isArray(entry.runways) ? entry.runways : [],
                    frequencies: Array.isArray(entry.frequencies) ? entry.frequencies : [],
                };
            },
            [airportsMap]
        );

        const handleAirportSelectChange = useCallback(
            (group, field, value) => {
                const airportId = value !== '' ? String(value) : null;

                updateGroupAirports(group.id, (airportsState) => {
                    if (airportId) {
                        airportsState[field] = resolveAirportOption(airportId);
                    } else {
                        airportsState[field] = null;
                    }

                    if (field === 'departure' && airportsState.arrivalSameAsDeparture) {
                        airportsState.arrival = airportsState.departure;
                    }
                });
            },
            [updateGroupAirports, resolveAirportOption]
        );

        const handleArrivalSameToggle = useCallback(
            (group, checked) => {
                updateGroupAirports(group.id, (airportsState) => {
                    airportsState.arrivalSameAsDeparture = checked;
                    if (checked) {
                        airportsState.arrival = airportsState.departure;
                    } else {
                        airportsState.arrival = null;
                    }
                });
            },
            [updateGroupAirports]
        );

        useEffect(() => {
            async function loadAirports() {
                setAirportsLoading(true);
                setAirportsError(null);
                try {
                    const response = await fetch('/api/airports');
                    if (!response.ok) {
                        throw new Error(`Errore ${response.status}: impossibile caricare gli aeroporti`);
                    }

                    const json = await response.json();
                    const items = Array.isArray(json?.airports) ? json.airports : [];
                    const normalized = items
                        .map((airport) => {
                            if (airport && typeof airport === 'object') {
                                const id = airport.id ?? airport.airport_id ?? null;
                                if (id === null || id === undefined) {
                                    return null;
                                }

                                return {
                                    id: String(id),
                                    name: typeof airport.name === 'string' ? airport.name : `Airport ${id}`,
                                    dcs_code:
                                        typeof airport.dcs_code === 'string'
                                            ? airport.dcs_code
                                            : typeof airport.code === 'string'
                                            ? airport.code
                                            : null,
                                    tacan: typeof airport.tacan === 'string' ? airport.tacan : null,
                                    runways: Array.isArray(airport.runways) ? airport.runways : [],
                                    frequencies: Array.isArray(airport.frequencies) ? airport.frequencies : [],
                                };
                            }

                            return null;
                        })
                        .filter(Boolean);

                    normalized.sort((a, b) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' }));
                    setAirports(normalized);
                } catch (err) {
                    setAirportsError(err instanceof Error ? err.message : 'Errore nel caricamento degli aeroporti');
                    setAirports([]);
                } finally {
                    setAirportsLoading(false);
                }
            }

            loadAirports();
        }, []);

        const fetchMixes = useCallback(async () => {
            setMixesLoading(true);
            setMixesError(null);
            try {
                const response = await fetch('/api/mixes');
                if (!response.ok) {
                    throw new Error(`Errore ${response.status}: impossibile caricare le mix salvate`);
                }

                const json = await response.json();
                const items = Array.isArray(json?.mixes) ? json.mixes : [];

                const normalized = items
                    .map((mix) => {
                        const rawId = typeof mix.id === 'number' ? mix.id : Number(mix.id);
                        if (!Number.isFinite(rawId)) {
                            return null;
                        }

                        const groupIds = Array.isArray(mix.group_ids)
                            ? mix.group_ids.map((value) => String(value))
                            : [];

                        return {
                            id: rawId,
                            name: typeof mix.name === 'string' && mix.name.trim() !== '' ? mix.name : `Mix #${rawId}`,
                            missionName:
                                typeof mix.mission_name === 'string' && mix.mission_name.trim() !== ''
                                    ? mix.mission_name
                                    : null,
                            missionTheatre:
                                typeof mix.mission_theatre === 'string' && mix.mission_theatre.trim() !== ''
                                    ? mix.mission_theatre
                                    : null,
                            missionDate:
                                typeof mix.mission_date === 'string' && mix.mission_date.trim() !== ''
                                    ? mix.mission_date
                                    : null,
                            groupIds,
                            groupCount:
                                typeof mix.group_count === 'number' && Number.isFinite(mix.group_count)
                                    ? mix.group_count
                                    : groupIds.length,
                            createdAt:
                                typeof mix.created_at === 'string' && mix.created_at.trim() !== ''
                                    ? mix.created_at
                                    : null,
                        };
                    })
                    .filter(Boolean);

                setMixes(normalized);
            } catch (err) {
                setMixesError(err instanceof Error ? err.message : 'Errore nel caricamento delle mix');
                setMixes([]);
            } finally {
                setMixesLoading(false);
            }
        }, []);

        useEffect(() => {
            fetchMixes();
        }, [fetchMixes]);

        useEffect(() => {
            if (selectedMixId === null) {
                setSelectedMixDetail(null);
                setSelectedMixDetailError(null);
                setSelectedMixDetailLoading(false);
                return;
            }

            loadMixDetail(selectedMixId);
        }, [selectedMixId, loadMixDetail]);

        useEffect(() => {
            if (selectedMixId === null) {
                return;
            }

            const match = mixes.find((mix) => mix.id === selectedMixId);
            if (!match) {
                setSelectedMixId(null);
                return;
            }

            setSelectedGroupIdsForMix((prev) => {
                const matchIds = match.groupIds ?? [];
                if (prev.length === matchIds.length) {
                    const prevSet = new Set(prev);
                    const unchanged = matchIds.every((id) => prevSet.has(id));
                    if (unchanged) {
                        return prev;
                    }
                }

                return matchIds;
            });

            if (!mixName) {
                setMixName(match.name);
            }
        }, [mixes, selectedMixId, mixName]);

        useEffect(() => {
            if (!saveMixSuccess) {
                return undefined;
            }

            const timeoutId = setTimeout(() => {
                setSaveMixSuccess(null);
            }, 3200);

            return () => clearTimeout(timeoutId);
        }, [saveMixSuccess]);

        const groups = useMemo(() => {
            if (overrideGroups !== null) {
                return overrideGroups;
            }

            return extractGroups(mission);
        }, [mission, overrideGroups]);

        useEffect(() => {
            const validIds = new Set(groups.map((group) => group.id));

            setGroupMetadata((prev) => {
                const entries = Object.entries(prev);
                let changed = false;
                const next = {};

                entries.forEach(([groupId, meta]) => {
                    if (validIds.has(groupId)) {
                        next[groupId] = meta;
                    } else {
                        changed = true;
                    }
                });

                return changed ? next : prev;
            });
        }, [groups]);
        const selectedGroupIdSet = useMemo(
            () => new Set(selectedGroupIdsForMix.map((id) => String(id))),
            [selectedGroupIdsForMix]
        );
        const activeMix = useMemo(() => {
            if (selectedMixId === null) {
                return null;
            }

            return mixes.find((mix) => mix.id === selectedMixId) ?? null;
        }, [mixes, selectedMixId]);
        const activeMixGroupIdSet = useMemo(() => {
            if (!activeMix) {
                return new Set();
            }

            return new Set((activeMix.groupIds ?? []).map((id) => String(id)));
        }, [activeMix]);
        const normalizedSearch = searchTerm.trim().toLowerCase();
        const filteredGroups = useMemo(() => {
            if (!normalizedSearch) {
                return groups;
            }

            return groups.filter((group) => {
                const haystack = [
                    group.name ?? '',
                    group.category ?? '',
                    group.countryName ?? '',
                ]
                    .join(' ')
                    .toLowerCase();

                return haystack.includes(normalizedSearch);
            });
        }, [groups, normalizedSearch]);
        const groupsSortedByPackage = useMemo(() => {
            const sorted = [...filteredGroups];
            sorted.sort((a, b) => {
                const pkgA = (groupMetadata[a.id]?.package ?? '').trim().toLowerCase();
                const pkgB = (groupMetadata[b.id]?.package ?? '').trim().toLowerCase();

                if (pkgA === pkgB) {
                    return (a.name ?? '').localeCompare(b.name ?? '', 'it', { sensitivity: 'base' });
                }

                if (pkgA === '') {
                    return 1;
                }

                if (pkgB === '') {
                    return -1;
                }

                return pkgA.localeCompare(pkgB, 'it', { sensitivity: 'base' });
            });

            return sorted;
        }, [filteredGroups, groupMetadata]);
        const selectedGroup = useMemo(
            () => filteredGroups.find((group) => group.id === selectedGroupId) ?? null,
            [filteredGroups, selectedGroupId]
        );
        const units = selectedGroup?.units ?? [];
        const selectedUnit = useMemo(
            () => units.find((unit) => unit.id === selectedUnitId) ?? null,
            [units, selectedUnitId]
        );
        const selectedGroupsForMix = useMemo(
            () => groups.filter((group) => selectedGroupIdSet.has(group.id)),
            [groups, selectedGroupIdSet]
        );
        const selectedPackagesSummary = useMemo(() => {
            if (selectedGroupIdsForMix.length === 0) {
                return [];
            }

            const summaryMap = new Map();
            selectedGroupIdsForMix.forEach((groupId) => {
                const metadata = groupMetadata[groupId] ?? {};
                const packageLabelRaw = metadata.package ?? '';
                const packageLabel = isNonEmptyString(packageLabelRaw) ? packageLabelRaw.trim() : 'Senza package';

                summaryMap.set(packageLabel, (summaryMap.get(packageLabel) ?? 0) + 1);
            });

            return Array.from(summaryMap.entries()).map(([label, count]) => ({
                label,
                count,
            }));
        }, [selectedGroupIdsForMix, groupMetadata]);
        const packagesSummaryText = useMemo(() => {
            if (selectedPackagesSummary.length === 0) {
                return null;
            }

            return selectedPackagesSummary
                .map(({ label, count }) => `${label}${count > 1 ? ` (${count})` : ''}`)
                .join(' • ');
        }, [selectedPackagesSummary]);
        const isEditingExistingMix = selectedMixId !== null;
        const missionStartSeconds =
            typeof mission?.orario_iniziale_secondi === 'number' ? mission.orario_iniziale_secondi : null;
        const missionDate = mission?.mission_date ?? mission?.processed_mission?.mission_date ?? null;
        const selectedGroupMetadata = selectedGroup ? groupMetadata[selectedGroup.id] ?? {} : {};
        const selectedGroupPackageValue =
            typeof selectedGroupMetadata.package === 'string' ? selectedGroupMetadata.package : '';
        const selectedGroupRadioNotes =
            selectedGroupMetadata.radioNotes && typeof selectedGroupMetadata.radioNotes === 'object'
                ? selectedGroupMetadata.radioNotes
                : {};
        const selectedGroupTotWaypointId =
            selectedGroupMetadata.totWaypointId !== undefined && selectedGroupMetadata.totWaypointId !== null
                ? String(selectedGroupMetadata.totWaypointId)
                : null;
        const selectedGroupTotStoredMissionTime =
            typeof selectedGroupMetadata.totMissionTime === 'string' &&
            selectedGroupMetadata.totMissionTime.trim() !== ''
                ? selectedGroupMetadata.totMissionTime.trim()
                : null;
        const selectedGroupTotStoredWaypointName =
            typeof selectedGroupMetadata.totWaypointName === 'string' &&
            selectedGroupMetadata.totWaypointName.trim() !== ''
                ? selectedGroupMetadata.totWaypointName.trim()
                : null;
        const selectedGroupTotSteerpoint =
            selectedGroup && selectedGroupTotWaypointId
                ? findSteerpointByIdentifier(selectedGroup.steerpoints ?? [], selectedGroupTotWaypointId)
                : null;
        const selectedGroupTotMissionTime =
            computeSteerpointMissionTime(selectedGroupTotSteerpoint, missionStartSeconds) ??
            selectedGroupTotStoredMissionTime;
        const selectedGroupTotWaypointName =
            selectedGroupTotSteerpoint?.name ?? selectedGroupTotStoredWaypointName;
        const selectedPackageNormalized = isNonEmptyString(selectedGroupPackageValue)
            ? selectedGroupPackageValue.trim().toLowerCase()
            : null;
        const selectedGroupAirports =
            selectedGroupMetadata && typeof selectedGroupMetadata.airports === 'object'
                ? selectedGroupMetadata.airports
                : {
                      departure: null,
                      arrival: null,
                      alternate: null,
                      arrivalSameAsDeparture: false,
                  };
        const groupsSharingPackage = useMemo(() => {
            if (!selectedPackageNormalized || !selectedGroup) {
                return [];
            }

                    return groups.filter((group) => {
                        if (group.id === selectedGroup.id) {
                            return false;
                        }

                const meta = groupMetadata[group.id];
                const pkgValue =
                    meta && typeof meta.package === 'string' ? meta.package.trim().toLowerCase() : '';

                return pkgValue !== '' && pkgValue === selectedPackageNormalized;
            });
        }, [groups, groupMetadata, selectedGroup, selectedPackageNormalized]);
        const canEditSelectedGroupMetadata = Boolean(selectedGroup);
        const takeoffTime = useMemo(() => {
            if (!selectedGroup) {
                return null;
            }

            const firstSteer = Array.isArray(selectedGroup.steerpoints) ? selectedGroup.steerpoints[0] : null;
            if (!firstSteer) {
                return null;
            }

            if (firstSteer.mission_time) {
                return firstSteer.mission_time;
            }

            if (typeof missionStartSeconds === 'number' && typeof firstSteer.eta === 'number') {
                return formatClockTime(missionStartSeconds + firstSteer.eta);
            }

            return null;
        }, [selectedGroup, missionStartSeconds]);
        const airportOptions = useMemo(() => {
            if (!Array.isArray(airports) || airports.length === 0) {
                return [{ value: '', label: airportsLoading ? 'Caricamento...' : 'Nessun aeroporto disponibile' }];
            }

            const base = airports.map((airport) => {
                const labelParts = [airport.name ?? airport.id];
                if (airport.dcs_code) {
                    labelParts.push(`(${airport.dcs_code})`);
                }

                return {
                    value: airport.id,
                    label: labelParts.join(' '),
                };
            });

            return [{ value: '', label: 'Seleziona aeroporto' }, ...base];
        }, [airports, airportsLoading]);

        const handleTotWaypointChange = useCallback(
            (group, waypointId) => {
                if (!group) {
                    return;
                }

                const stringId = String(group.id);
                const normalizedId =
                    waypointId !== null && waypointId !== undefined && waypointId !== ''
                        ? String(waypointId)
                        : null;
                const steerpoints = Array.isArray(group.steerpoints) ? group.steerpoints : [];

                setGroupMetadata((prev) => {
                    const previous = createDefaultGroupMetadata(prev[stringId]);
                    let totWaypointId = normalizedId;
                    let totMissionTime = null;
                    let totWaypointName = null;

                    if (totWaypointId) {
                        const steerpoint = findSteerpointByIdentifier(steerpoints, totWaypointId);
                        if (steerpoint) {
                            totMissionTime =
                                computeSteerpointMissionTime(steerpoint, missionStartSeconds) ??
                                previous.totMissionTime;
                            totWaypointName = steerpoint.name ?? previous.totWaypointName ?? null;
                        } else {
                            totMissionTime = previous.totMissionTime;
                            totWaypointName = previous.totWaypointName;
                        }
                    }

                    const nextEntry = {
                        ...previous,
                        totWaypointId,
                        totMissionTime: totMissionTime ?? null,
                        totWaypointName: totWaypointName ?? null,
                    };

                    if (!hasGroupMetadataContent(nextEntry)) {
                        const { [stringId]: _removed, ...rest } = prev;
                        return rest;
                    }

                    return {
                        ...prev,
                        [stringId]: nextEntry,
                    };
                });
            },
            [missionStartSeconds]
        );

        const buildGroupsForPayload = useCallback(() => {
            if (selectedGroupIdsForMix.length === 0) {
                return [];
            }

            const selectedSet = new Set(selectedGroupIdsForMix.map((id) => String(id)));

            const resolveAirportForPayload = (airportInfo) => {
                const normalized = normalizeAirportMeta(airportInfo);
                if (!normalized || !normalized.id) {
                    return null;
                }

                const fromMap = airportsMap.get(normalized.id) ?? null;

                if (fromMap) {
                    return {
                        id: normalized.id,
                        name: fromMap.name ?? normalized.name ?? null,
                        dcs_code: fromMap.dcs_code ?? normalized.dcs_code ?? null,
                        tacan: fromMap.tacan ?? null,
                    };
                }

                return {
                    id: normalized.id,
                    name: normalized.name ?? null,
                    dcs_code: normalized.dcs_code ?? null,
                };
            };

            return groups
                .filter((group) => selectedSet.has(group.id))
                .map((group) => {
                    const metadata = groupMetadata[group.id] ?? {};
                    const packageValue =
                        typeof metadata.package === 'string' ? metadata.package.trim() : '';
                    const radioNotesPayload = buildRadioNotesPayload(metadata.radioNotes ?? {});

                    const payloadGroup = {
                        id: group.id,
                        name: group.name ?? null,
                        category: group.category ?? null,
                        countryName: group.countryName ?? null,
                        countryKey: group.countryKey ?? null,
                        task: group.data?.task ?? group.task ?? null,
                        sharedRadios: group.sharedRadios ?? null,
                        steerpoints: group.steerpoints ?? null,
                        units: group.units ?? [],
                    };

                    if (packageValue !== '') {
                        payloadGroup.package = packageValue;
                    }

                    if (radioNotesPayload) {
                        payloadGroup.radio_notes = radioNotesPayload;
                    }

                    const totWaypointId =
                        metadata.totWaypointId !== undefined && metadata.totWaypointId !== null
                            ? String(metadata.totWaypointId)
                            : null;

                    if (totWaypointId) {
                        const steerpoints = Array.isArray(group.steerpoints) ? group.steerpoints : [];
                        const matchingSteerpoint = findSteerpointByIdentifier(steerpoints, totWaypointId);

                        let totMissionTime =
                            typeof metadata.totMissionTime === 'string' && metadata.totMissionTime.trim() !== ''
                                ? metadata.totMissionTime.trim()
                                : null;
                        let totWaypointName =
                            typeof metadata.totWaypointName === 'string' && metadata.totWaypointName.trim() !== ''
                                ? metadata.totWaypointName.trim()
                                : null;

                        if (matchingSteerpoint) {
                            const computedMissionTime = computeSteerpointMissionTime(
                                matchingSteerpoint,
                                missionStartSeconds
                            );
                            if (computedMissionTime) {
                                totMissionTime = computedMissionTime;
                            }
                            if (matchingSteerpoint.name) {
                                totWaypointName = matchingSteerpoint.name;
                            }
                        }

                        const totPayload = {
                            waypoint_id: totWaypointId,
                        };

                        if (isNonEmptyString(totWaypointName)) {
                            totPayload.waypoint_name = totWaypointName;
                        }

                        if (isNonEmptyString(totMissionTime)) {
                            totPayload.mission_time = totMissionTime;
                        }

                        payloadGroup.tot = totPayload;
                    }

                    if (metadata.airports && typeof metadata.airports === 'object') {
                        const airportsPayload = {};

                        const departurePayload = resolveAirportForPayload(metadata.airports.departure);
                        if (departurePayload) {
                            airportsPayload.departure = departurePayload;
                        }

                        const alternatePayload = resolveAirportForPayload(metadata.airports.alternate);
                        if (alternatePayload) {
                            airportsPayload.alternate = alternatePayload;
                        }

                        const arrivalSame = Boolean(metadata.airports.arrivalSameAsDeparture);
                        if (arrivalSame && departurePayload) {
                            airportsPayload.arrival_same_as_departure = true;
                            airportsPayload.arrival = departurePayload;
                        } else {
                            const arrivalPayload = resolveAirportForPayload(metadata.airports.arrival);
                            if (arrivalPayload) {
                                airportsPayload.arrival = arrivalPayload;
                            }
                        }

                        if (Object.keys(airportsPayload).length > 0) {
                            payloadGroup.airports = airportsPayload;
                        }
                    }

                    return payloadGroup;
                });
        }, [groups, groupMetadata, selectedGroupIdsForMix, missionStartSeconds, airportsMap]);
        const buildMissionMeta = useCallback(() => {
            const roeValue = typeof missionRoe === 'string' ? missionRoe.trim() : '';
            const threatsValue = typeof missionThreats === 'string' ? missionThreats.trim() : '';

            const meta = {
                nome_missione:
                    mission?.nome_missione ??
                    mission?.processed_mission?.nome_missione ??
                    null,
                teatro:
                    mission?.teatro ??
                    mission?.processed_mission?.teatro ??
                    null,
                mission_date: missionDate ?? null,
            };

            if (roeValue !== '') {
                meta.roe = roeValue;
            }

            if (threatsValue !== '') {
                meta.threats = threatsValue;
            }

            return meta;
        }, [mission, missionDate, missionRoe, missionThreats]);

        function toggleGroupSelection(groupId, forceValue) {
            if (!groupId) {
                return;
            }

            setSaveMixError(null);
            setSaveMixSuccess(null);

            const stringId = String(groupId);
            let shouldRemoveMetadata = false;

            setSelectedGroupIdsForMix((prev) => {
                const next = new Set(prev.map((id) => String(id)));
                const isCurrentlySelected = next.has(stringId);
                const shouldSelect = typeof forceValue === 'boolean' ? forceValue : !isCurrentlySelected;

                if (shouldSelect) {
                    next.add(stringId);
                } else {
                    if (isCurrentlySelected) {
                        shouldRemoveMetadata = true;
                    }
                    next.delete(stringId);
                }

                return Array.from(next);
            });

            if (shouldRemoveMetadata) {
                removeGroupMetadata(stringId);
            }
        }

        async function handleSaveMix(event) {
            if (event && typeof event.preventDefault === 'function') {
                event.preventDefault();
            }

            setSaveMixError(null);
            setSaveMixSuccess(null);

            const trimmedName = mixName.trim();
            if (trimmedName === '') {
                setSaveMixError('Inserisci un nome per la mix.');
                return;
            }

            if (selectedGroupIdsForMix.length === 0) {
                setSaveMixError('Seleziona almeno un gruppo.');
                return;
            }

            const groupsForPayload = buildGroupsForPayload();

            const missionMeta = buildMissionMeta();

            setSavingMix(true);

            try {
                const response = await fetch('/api/mixes', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        name: trimmedName,
                        groupIds: selectedGroupIdsForMix,
                        groups: groupsForPayload,
                        mission: missionMeta,
                    }),
                });

                let data = null;
                try {
                    data = await response.json();
                } catch (jsonError) {
                    data = null;
                }

                if (!response.ok) {
                    const message =
                        data && typeof data.error === 'string'
                            ? data.error
                            : `Errore ${response.status}: impossibile salvare la mix`;
                    throw new Error(message);
                }

                const savedMix = data && typeof data === 'object' && data !== null ? data.mix ?? null : null;

                setSaveMixSuccess('Mix salvata con successo.');
                setMixName('');

                await fetchMixes();

                if (savedMix && (typeof savedMix.id === 'number' || typeof savedMix.id === 'string')) {
                    const savedId = Number(savedMix.id);
                    if (!Number.isNaN(savedId)) {
                        setSelectedMixId(savedId);
                    }
                }
            } catch (err) {
                setSaveMixError(err instanceof Error ? err.message : 'Errore durante il salvataggio.');
            } finally {
                setSavingMix(false);
            }
        }

        async function handleUpdateMix(event) {
            if (event && typeof event.preventDefault === 'function') {
                event.preventDefault();
            }

            if (selectedMixId === null) {
                setSaveMixError('Seleziona una mix da aggiornare.');
                return;
            }

            setSaveMixError(null);
            setSaveMixSuccess(null);

            const trimmedName = mixName.trim();
            if (trimmedName === '') {
                setSaveMixError('Inserisci un nome per la mix.');
                return;
            }

            if (selectedGroupIdsForMix.length === 0) {
                setSaveMixError('Seleziona almeno un gruppo.');
                return;
            }

            const groupsForPayload = buildGroupsForPayload();
            if (groupsForPayload.length === 0) {
                setSaveMixError('Impossibile aggiornare la mix senza gruppi selezionati.');
                return;
            }

            const missionMeta = buildMissionMeta();

            setSavingMix(true);

            try {
                const response = await fetch(`/api/mixes/${encodeURIComponent(selectedMixId)}`, {
                    method: 'PUT',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        name: trimmedName,
                        groupIds: selectedGroupIdsForMix,
                        groups: groupsForPayload,
                        mission: missionMeta,
                    }),
                });

                let data = null;
                try {
                    data = await response.json();
                } catch (jsonError) {
                    data = null;
                }

                if (!response.ok) {
                    const message =
                        data && typeof data.error === 'string'
                            ? data.error
                            : `Errore ${response.status}: impossibile aggiornare la mix`;
                    throw new Error(message);
                }

                setSaveMixSuccess('Mix aggiornata con successo.');

                await fetchMixes();
                await loadMixDetail(selectedMixId);
            } catch (err) {
                setSaveMixError(err instanceof Error ? err.message : 'Errore durante l\'aggiornamento.');
            } finally {
                setSavingMix(false);
            }
        }

        function clearMixSelection() {
            setSelectedMixId(null);
            setSelectedGroupIdsForMix([]);
            setMixName('');
            setSaveMixError(null);
            setSaveMixSuccess(null);
            setGroupMetadata({});
        }

        async function exportGroupReport(group) {
            if (!group) {
                return;
            }

            setExportError(null);
            setExporting(true);
            try {
                const response = await fetch(`/api/mission/group/${encodeURIComponent(group.id)}/export`, {
                    method: 'GET',
                });
                if (!response.ok) {
                    const errText = await response.text();
                    throw new Error(errText || `Errore ${response.status}`);
                }

                const blob = await response.blob();
                const url = window.URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                const missionName = mission?.nome_missione ?? 'mission';
                const filename = `${missionName}_${group.name ?? 'group'}.docx`.replace(/\s+/g, '_');
                link.download = filename;
                document.body.appendChild(link);
                link.click();
                link.remove();
                window.URL.revokeObjectURL(url);
            } catch (err) {
                setExportError(err instanceof Error ? err.message : 'Errore durante l\'esportazione');
            } finally {
                setExporting(false);
            }
        }

        useEffect(() => {
            if (filteredGroups.length === 0) {
                setSelectedGroupId(null);
                return;
            }

            if (!selectedGroupId || !filteredGroups.some((group) => group.id === selectedGroupId)) {
                setSelectedGroupId(filteredGroups[0].id);
            }
        }, [filteredGroups, selectedGroupId]);

        useEffect(() => {
            if (units.length === 0) {
                setSelectedUnitId(null);
                return;
            }

            if (!selectedUnitId || !units.some((unit) => unit.id === selectedUnitId)) {
                setSelectedUnitId(units[0].id);
            }
        }, [units, selectedUnitId]);

        if (!mission) {
            return React.createElement(
                'div',
                { className: 'mission-app mission-selection' },
                React.createElement(
                    'main',
                    { className: 'mission-selection-body' },
                    React.createElement(
                        'div',
                        { className: 'selection-grid' },
                        React.createElement(
                            'section',
                            { className: 'panel selection-panel' },
                            React.createElement('h2', null, 'Seleziona la missione'),
                            missionError &&
                                React.createElement('div', { className: 'selection-error' }, missionError),
                            React.createElement(
                                'div',
                                { className: 'selection-actions' },
                                React.createElement(
                                    'button',
                                    {
                                        type: 'button',
                                        className: 'selection-button',
                                        onClick: loadMissionFromServer,
                                        disabled: missionLoading,
                                    },
                                    missionLoading ? 'Caricamento…' : 'Usa missione dal server'
                                ),
                                React.createElement(
                                    'label',
                                    { className: 'selection-upload' },
                                    React.createElement('span', null, 'Oppure carica un file JSON'),
                                    React.createElement('input', {
                                        type: 'file',
                                        accept: '.json,application/json',
                                        onChange: handleMissionFileUpload,
                                        disabled: missionLoading,
                                    })
                                )
                            ),
                            missionLoading &&
                                React.createElement(
                                    'div',
                                    { className: 'selection-hint' },
                                    'Caricamento missione in corso…'
                                )
                        ),
                        React.createElement(
                            'section',
                            { className: 'panel selection-panel mixes-panel' },
                            React.createElement('h2', null, 'Missioni salvate'),
                            mixesLoading
                                ? React.createElement('div', { className: 'selection-hint' }, 'Caricamento mix...')
                                : mixesError
                                ? React.createElement('div', { className: 'selection-error' }, mixesError)
                                : mixes.length === 0
                                ? React.createElement('div', { className: 'selection-hint' }, 'Nessuna mix salvata.')
                                : React.createElement(
                                      'div',
                                      { className: 'mix-list selection-mix-list' },
                                      mixes.map((mix) =>
                                          React.createElement(
                                              'button',
                                              {
                                                  key: mix.id,
                                                  type: 'button',
                                                  className: `mix-item${selectedMixId === mix.id ? ' active' : ''}`,
                                                  onClick: () => handleMixLoadFromSelection(mix),
                                                  disabled: missionLoading,
                                              },
                                              React.createElement('span', { className: 'mix-item-title' }, mix.name),
                                              React.createElement(
                                                  'span',
                                                  { className: 'mix-item-subtitle' },
                                                  `${mix.groupCount} gruppi${mix.missionName ? ` • ${mix.missionName}` : ''}`
                                              ),
                                              mix.missionTheatre &&
                                                  React.createElement(
                                                      'span',
                                                      { className: 'mix-item-subtitle' },
                                                      mix.missionTheatre
                                                  ),
                                              mix.missionDate &&
                                                  React.createElement(
                                                      'span',
                                                      { className: 'mix-item-subtitle' },
                                                      mix.missionDate
                                                  )
                                          )
                                      )
                                  )
                        )
                    )
                )
            );
        }

        const missionMeta = mission.nome_missione || mission.teatro
            ? `${mission.nome_missione ?? 'Missione'} • ${mission.teatro ?? 'Teatro sconosciuto'}`
            : 'Missione DCS';

        const missionStartTime = mission.orario_iniziale_secondi
            ? `T0: ${new Date(mission.orario_iniziale_secondi * 1000).toISOString().substring(11, 19)}`
            : null;

        return React.createElement(
            'div',
            { className: 'mission-app' },
            React.createElement(
                'header',
                { className: 'mission-header' },
                React.createElement('h1', null, missionMeta),
                missionStartTime &&
                    React.createElement('div', { className: 'subtitle' }, missionStartTime),
                missionDate &&
                    React.createElement('div', { className: 'subtitle' }, `Data missione: ${missionDate}`),
                React.createElement(
                    'div',
                    { className: 'mission-header-actions' },
                    missionSource &&
                        React.createElement(
                            'span',
                            { className: 'mission-source-badge' },
                            `Fonte: ${missionSource}`
                        ),
                    React.createElement(
                        'button',
                        {
                            type: 'button',
                            className: 'selection-button',
                            onClick: resetMissionSelection,
                        },
                        'Cambia missione'
                    )
                ),
                React.createElement(
                    'div',
                    { className: 'subtitle' },
                    `Totale gruppi: ${groups.length}`
                )
            ),
            React.createElement(
                'main',
                { className: 'mission-body' },
                React.createElement(
                    'section',
                    { className: 'panel panel-mix' },
                    React.createElement('h2', null, 'Mix missione'),
                    React.createElement(
                        'form',
                        {
                            className: 'mix-form',
                            onSubmit: isEditingExistingMix ? handleUpdateMix : handleSaveMix,
                        },
                        React.createElement('input', {
                            type: 'text',
                            className: 'mix-name-input',
                            placeholder: 'Nome della mix...',
                            value: mixName,
                            onChange: (event) => setMixName(event.target.value),
                        }),
                        React.createElement(
                            'div',
                            { className: 'mix-form-actions' },
                        React.createElement(
                            'button',
                            {
                                type: 'submit',
                                className: 'mix-save-button',
                                disabled: savingMix,
                            },
                            isEditingExistingMix
                                ? savingMix
                                    ? 'Aggiornamento…'
                                    : 'Aggiorna mix'
                                : savingMix
                                ? 'Salvataggio…'
                                : 'Salva mix'
                        ),
                            React.createElement(
                                'button',
                                {
                                    type: 'button',
                                    className: 'mix-clear-button',
                                    onClick: clearMixSelection,
                                    disabled: savingMix || (selectedGroupIdsForMix.length === 0 && mixName.trim() === ''),
                                },
                                'Svuota selezione'
                            )
                        )
                    ),
                    saveMixError &&
                        React.createElement('div', { className: 'mix-feedback mix-feedback-error' }, saveMixError),
                    saveMixSuccess &&
                        React.createElement('div', { className: 'mix-feedback mix-feedback-success' }, saveMixSuccess),
                    React.createElement(
                        'div',
                        { className: 'mission-meta-form' },
                        React.createElement(
                            'div',
                            { className: 'mission-meta-field' },
                            React.createElement('label', null, 'ROE'),
                            React.createElement('textarea', {
                                value: missionRoe,
                                onChange: (event) => setMissionRoe(event.target.value),
                                placeholder: 'Rules of Engagement',
                            })
                        ),
                        React.createElement(
                            'div',
                            { className: 'mission-meta-field' },
                            React.createElement('label', null, 'Minacce'),
                            React.createElement('textarea', {
                                value: missionThreats,
                                onChange: (event) => setMissionThreats(event.target.value),
                                placeholder: 'Threats / Minacce',
                            })
                        )
                    ),
                    React.createElement(
                        'div',
                        { className: 'mix-selected-summary' },
                        React.createElement(
                            'span',
                            { className: 'mix-selected-count' },
                            `Gruppi selezionati: ${selectedGroupIdsForMix.length}`
                        ),
                        activeMix &&
                            React.createElement(
                                'span',
                                { className: 'mix-active-meta' },
                                `Mix attiva: ${activeMix.name}`
                            ),
                        packagesSummaryText &&
                            React.createElement(
                                'span',
                                { className: 'mix-package-summary' },
                                `Package: ${packagesSummaryText}`
                            ),
                        selectedMixDetailLoading &&
                            React.createElement(
                                'span',
                                { className: 'mix-active-meta' },
                                'Caricamento dettagli mix…'
                            ),
                        missionRoe &&
                            React.createElement(
                                'span',
                                { className: 'mix-active-meta' },
                                `ROE: ${missionRoe}`
                            ),
                        missionThreats &&
                            React.createElement(
                                'span',
                                { className: 'mix-active-meta' },
                                `Minacce: ${missionThreats}`
                            ),
                        airportsError &&
                            React.createElement(
                                'span',
                                { className: 'mix-package-summary' },
                                `Errore aeroporti: ${airportsError}`
                            )
                    ),
                    selectedMixDetailError &&
                        React.createElement('div', { className: 'mix-feedback mix-feedback-error' }, selectedMixDetailError),
                    selectedGroupsForMix.length > 0
                        ? React.createElement(
                              'div',
                              { className: 'mix-selected-tags' },
                              selectedGroupsForMix.map((group) =>
                                  React.createElement(
                                      'span',
                                      { key: group.id, className: 'mix-tag' },
                                      (function () {
                                          const metadata = createDefaultGroupMetadata(groupMetadata[group.id]);
                                          const parts = [group.name ?? group.id];

                                          const tagPackage =
                                              typeof metadata.package === 'string'
                                                  ? metadata.package.trim()
                                                  : '';
                                          if (tagPackage !== '') {
                                              parts.push(`PKG ${tagPackage}`);
                                          }

                                          let totLabel = null;
                                          if (metadata.totWaypointId) {
                                              const steerpoint = findSteerpointByIdentifier(
                                                  group.steerpoints ?? [],
                                                  metadata.totWaypointId
                                              );
                                              const missionTime =
                                                  computeSteerpointMissionTime(steerpoint, missionStartSeconds) ??
                                                  metadata.totMissionTime ??
                                                  null;
                                              const waypointName = steerpoint?.name ?? metadata.totWaypointName ?? null;

                                              if (missionTime) {
                                                  totLabel = waypointName
                                                      ? `${missionTime} (${waypointName})`
                                                      : missionTime;
                                              }
                                          }

                                          if (isNonEmptyString(totLabel)) {
                                              parts.push(`TOT ${totLabel}`);
                                          }

                                          return parts.join(' • ');
                                      })()
                                  )
                              )
                          )
                        : React.createElement('div', { className: 'empty-state' }, 'Nessun gruppo selezionato.'),
                    React.createElement('h3', { className: 'section-title' }, 'Mix salvate'),
                    mixesLoading
                        ? React.createElement('div', { className: 'empty-state' }, 'Caricamento mix...')
                        : mixesError
                        ? React.createElement('div', { className: 'mix-feedback mix-feedback-error' }, mixesError)
                        : mixes.length === 0
                        ? React.createElement('div', { className: 'empty-state' }, 'Nessuna mix salvata.')
                        : React.createElement(
                              'div',
                              { className: 'mix-list' },
                              mixes.map((mix) =>
                                  React.createElement(
                                      'button',
                                      {
                                          key: mix.id,
                                          type: 'button',
                                          className: `mix-item${selectedMixId === mix.id ? ' active' : ''}`,
                                          onClick: () => {
                                              if (selectedMixId === mix.id) {
                                                  setSelectedMixId(null);
                                                  setSaveMixError(null);
                                                  setSaveMixSuccess(null);
                                              } else {
                                                  setSelectedMixId(mix.id);
                                                  setMixName(mix.name);
                                              }
                                          },
                                      },
                                      React.createElement('span', { className: 'mix-item-title' }, mix.name),
                                      React.createElement(
                                          'span',
                                          { className: 'mix-item-subtitle' },
                                          `${mix.groupCount} gruppi${mix.missionName ? ` • ${mix.missionName}` : ''}`
                                      ),
                                      mix.missionTheatre &&
                                          React.createElement(
                                              'span',
                                              { className: 'mix-item-subtitle' },
                                              mix.missionTheatre
                                          ),
                                      mix.missionDate &&
                                          React.createElement(
                                              'span',
                                              { className: 'mix-item-subtitle' },
                                              mix.missionDate
                                          )
                                  )
                              )
                          )
                ),
                React.createElement(
                    'section',
                    { className: 'panel' },
                    React.createElement('h2', null, 'Gruppi'),
                    React.createElement(
                        'div',
                        { className: 'search' },
                        React.createElement('input', {
                            type: 'text',
                            className: 'search-input',
                            placeholder: 'Filtra per nome, categoria o nazione...',
                            value: searchTerm,
                            onChange: (event) => setSearchTerm(event.target.value),
                        })
                    ),
                    filteredGroups.length === 0
                        ? React.createElement('div', { className: 'empty-state' }, 'Nessun gruppo trovato.')
                        : (function () {
                              const groupChildren = [];

                              if (filteredGroups.length !== groups.length) {
                                  groupChildren.push(
                                      React.createElement(
                                          'div',
                                          { key: 'search-meta', className: 'search-meta' },
                                          `Mostrati ${filteredGroups.length} gruppi su ${groups.length}`
                                      )
                                  );
                              }

                              const orderedGroups = groupsSortedByPackage;
                              let lastPackageKey = Symbol('initial');

                              orderedGroups.forEach((group) => {
                                  const rawPackage = groupMetadata[group.id]?.package ?? '';
                                  const packageValue =
                                      typeof rawPackage === 'string' ? rawPackage.trim() : '';
                                  const packageKey = packageValue !== '' ? packageValue : '__no_package__';
                                  if (packageKey !== lastPackageKey) {
                                      lastPackageKey = packageKey;
                                      groupChildren.push(
                                          React.createElement(
                                              'div',
                                              {
                                                  key: `package-header-${packageKey}`,
                                                  className: 'package-header',
                                              },
                                              packageValue !== '' ? `Package ${packageValue}` : 'Senza package'
                                          )
                                      );
                                  }

                                  const isActive = selectedGroupId === group.id;
                                  const isInSelection = selectedGroupIdSet.has(group.id);
                                  const isInActiveMix = activeMixGroupIdSet.has(group.id);
                                  const packageValueNormalized = packageValue.toLowerCase();
                                  const rowClasses = ['group-row'];

                                  if (isActive) {
                                      rowClasses.push('active');
                                  }

                                  if (isInSelection) {
                                      rowClasses.push('selected-for-mix');
                                  }

                                  if (activeMixGroupIdSet.size > 0) {
                                      if (isInActiveMix) {
                                          rowClasses.push('in-active-mix');
                                      } else if (!isInSelection) {
                                          rowClasses.push('outside-active-mix');
                                      }
                                  }

                                  if (
                                      selectedPackageNormalized &&
                                      packageValueNormalized !== '' &&
                                      packageValueNormalized === selectedPackageNormalized &&
                                      selectedGroup &&
                                      group.id !== selectedGroup.id
                                  ) {
                                      rowClasses.push('shared-package');
                                  }

                                  groupChildren.push(
                                      React.createElement(
                                          'div',
                                          {
                                              key: group.id,
                                              className: rowClasses.join(' '),
                                              role: 'button',
                                              tabIndex: 0,
                                              onClick: () => {
                                                  setSelectedGroupId(group.id);
                                                  setSelectedUnitId(null);
                                              },
                                              onKeyDown: (event) => {
                                                  if (event.key === 'Enter' || event.key === ' ') {
                                                      event.preventDefault();
                                                      setSelectedGroupId(group.id);
                                                      setSelectedUnitId(null);
                                                  }
                                              },
                                          },
                                          React.createElement(
                                              'div',
                                              { className: 'group-select' },
                                              React.createElement('input', {
                                                  type: 'checkbox',
                                                  className: 'group-checkbox',
                                                  checked: isInSelection,
                                                  onClick: (event) => event.stopPropagation(),
                                                  onChange: (event) => {
                                                      event.stopPropagation();
                                                      toggleGroupSelection(group.id, event.target.checked);
                                                  },
                                              })
                                          ),
                                          React.createElement(
                                              'div',
                                              { className: 'group-row-info' },
                                              React.createElement('span', { className: 'title' }, group.name),
                                              React.createElement(
                                                  'span',
                                                  { className: 'subtitle' },
                                                  `${group.category.toUpperCase()} • ${group.countryName} • ${group.units.length} unità`
                                              ),
                                              (function () {
                                                  const metadata = groupMetadata[group.id];
                                                  const totWaypointId =
                                                      metadata && metadata.totWaypointId !== undefined && metadata.totWaypointId !== null
                                                          ? String(metadata.totWaypointId)
                                                          : null;
                                                  if (!totWaypointId) {
                                                      return null;
                                                  }

                                                  const steerpoint = findSteerpointByIdentifier(
                                                      group.steerpoints ?? [],
                                                      totWaypointId
                                                  );
                                                  const missionTime =
                                                      computeSteerpointMissionTime(steerpoint, missionStartSeconds) ??
                                                      (typeof metadata?.totMissionTime === 'string'
                                                          ? metadata.totMissionTime
                                                          : null);

                                                  if (!isNonEmptyString(missionTime)) {
                                                      return null;
                                                  }

                                                  const waypointName =
                                                      steerpoint?.name ??
                                                      (typeof metadata?.totWaypointName === 'string'
                                                          ? metadata.totWaypointName
                                                          : null);

                                              return React.createElement(
                                                  'span',
                                                  { className: 'subtitle tot' },
                                                  `TOT ${missionTime}${waypointName ? ` • ${waypointName}` : ''}`
                                              );
                                          })(),
                                          packageValue !== '' &&
                                              React.createElement(
                                                  'span',
                                                  { className: 'group-package-tag' },
                                                  `Package ${packageValue}`
                                              )
                                          )
                                      )
                                  );
                              });

                              return React.createElement('div', { className: 'list' }, groupChildren);
                          })()
                ),
                React.createElement(
                    'section',
                    { className: 'panel' },
                    React.createElement('h2', null, 'Unità'),
                    !selectedGroup
                        ? React.createElement('div', { className: 'empty-state' }, 'Seleziona un gruppo.')
                        : units.length === 0
                        ? React.createElement('div', { className: 'empty-state' }, 'Nessuna unità nel gruppo.')
                        : React.createElement(
                              'div',
                              { className: 'list' },
                              units.map((unit) =>
                                  React.createElement(
                                      'button',
                                      {
                                          key: unit.id,
                                          className: selectedUnitId === unit.id ? 'active' : undefined,
                                          type: 'button',
                                          onClick: () => setSelectedUnitId(unit.id),
                                      },
                                      React.createElement('span', { className: 'title' }, unit.name ?? `Unità ${unit.unitKey}`),
                                      React.createElement(
                                          'span',
                                          { className: 'subtitle' },
                                          `${unit.type ?? 'Tipo sconosciuto'}`
                                      )
                                  )
                              )
                          )
                ),
                React.createElement(
                    'section',
                    { className: 'panel panel-details' },
                    React.createElement(
                        'div',
                        { className: 'panel-header-actions' },
                        React.createElement('h2', null, 'Dettagli gruppo'),
                        React.createElement(
                            'button',
                            {
                                type: 'button',
                                className: 'export-button',
                                onClick: () => exportGroupReport(selectedGroup),
                                disabled: !selectedGroup || exporting,
                            },
                            exporting ? 'Esportazione in corso…' : 'Scarica briefing (Word)'
                        )
                    ),
                    !selectedGroup
                        ? React.createElement('div', { className: 'empty-state' }, 'Seleziona un gruppo per vedere i dettagli.')
                        : React.createElement(
                              React.Fragment,
                              null,
                              exportError &&
                                  React.createElement('div', { className: 'export-error' }, exportError),
                              React.createElement(
                                  'div',
                                  { className: 'group-summary' },
                                  React.createElement(
                                      'div',
                                      { className: 'details-item' },
                                      React.createElement('span', null, 'Nome gruppo'),
                                      React.createElement(
                                          'div',
                                          { className: 'detail-value' },
                                          selectedGroup.name ?? '—'
                                      )
                                  ),
                                  React.createElement(
                                      'div',
                                      { className: 'details-item' },
                                      React.createElement('span', null, 'Categoria'),
                                      React.createElement(
                                          'div',
                                          { className: 'detail-value' },
                                          selectedGroup.category
                                              ? selectedGroup.category.toUpperCase()
                                              : '—'
                                      )
                                  ),
                                  React.createElement(
                                      'div',
                                      { className: 'details-item' },
                                      React.createElement('span', null, 'Nazione'),
                                      React.createElement(
                                          'div',
                                          { className: 'detail-value' },
                                          selectedGroup.countryName ?? '—'
                                      )
                                  ),
                                  React.createElement(
                                      'div',
                                      { className: 'details-item' },
                                      React.createElement('span', null, 'Task di missione'),
                                      React.createElement(
                                          'div',
                                          { className: 'detail-value' },
                                          formatValue(
                                              selectedGroup.data?.task ??
                                                  selectedGroup.task ??
                                                  '—'
                                          )
                                      )
                                  ),
                                  React.createElement(
                                      'div',
                                      { className: 'details-item' },
                                      React.createElement('span', null, 'Package'),
                                      canEditSelectedGroupMetadata
                                          ? React.createElement('input', {
                                                type: 'text',
                                                className: 'detail-input',
                                                placeholder: 'Es. ALFA',
                                                value: selectedGroupPackageValue,
                                                onChange: (event) =>
                                                    handlePackageChange(selectedGroup.id, event.target.value),
                                            })
                                          : React.createElement(
                                                'div',
                                                { className: 'detail-value' },
                                                isNonEmptyString(selectedGroupPackageValue) ? selectedGroupPackageValue : '—'
                                            )
                                  ),
                                  React.createElement(
                                      'div',
                                      { className: 'details-item' },
                                      React.createElement('span', null, 'Time on Target'),
                                      canEditSelectedGroupMetadata
                                          ? Array.isArray(selectedGroup.steerpoints) &&
                                            selectedGroup.steerpoints.length > 0
                                              ? React.createElement(
                                                    'div',
                                                    { className: 'detail-field' },
                                                    [
                                                        React.createElement(
                                                            'select',
                                                            {
                                                                key: 'tot-select',
                                                                className: 'detail-input',
                                                                value: selectedGroupTotWaypointId ?? '',
                                                                onChange: (event) =>
                                                                    handleTotWaypointChange(
                                                                        selectedGroup,
                                                                        event.target.value
                                                                    ),
                                                            },
                                                            [
                                                                React.createElement(
                                                                    'option',
                                                                    { key: 'none', value: '' },
                                                                    'Nessun TOT'
                                                                ),
                                                                selectedGroup.steerpoints.map((steerpoint, index) => {
                                                                    const identifier = getSteerpointIdentifier(
                                                                        steerpoint,
                                                                        index + 1
                                                                    );
                                                                    const missionTimeOption = computeSteerpointMissionTime(
                                                                        steerpoint,
                                                                        missionStartSeconds
                                                                    );
                                                                    const labelParts = [
                                                                        identifier !== ''
                                                                            ? `WP ${identifier}`
                                                                            : `WP ${index + 1}`,
                                                                        steerpoint.name ?? null,
                                                                        missionTimeOption ?? null,
                                                                    ].filter(Boolean);
                                                                    return React.createElement(
                                                                        'option',
                                                                        { key: identifier || index, value: identifier },
                                                                        labelParts.join(' • ')
                                                                    );
                                                                }),
                                                            ]
                                                        ),
                                                        selectedGroupTotMissionTime &&
                                                            React.createElement(
                                                                'div',
                                                                { key: 'tot-info', className: 'detail-subvalue' },
                                                                `TOT: ${selectedGroupTotMissionTime}${
                                                                    selectedGroupTotWaypointName
                                                                        ? ` • ${selectedGroupTotWaypointName}`
                                                                        : ''
                                                                }`
                                                            ),
                                                    ].filter(Boolean)
                                                )
                                              : React.createElement(
                                                    'div',
                                                    { className: 'detail-value' },
                                                    'Nessun waypoint disponibile'
                                                )
                                          : React.createElement(
                                                'div',
                                                { className: 'detail-value' },
                                                selectedGroupTotMissionTime
                                                    ? `${selectedGroupTotMissionTime}${
                                                          selectedGroupTotWaypointName
                                                              ? ` • ${selectedGroupTotWaypointName}`
                                                              : ''
                                                      }`
                                                    : '—'
                                            )
                                  ),
                                  React.createElement(
                                      'div',
                                      { className: 'details-item' },
                                      React.createElement('span', null, 'Takeoff'),
                                      React.createElement(
                                          'div',
                                          { className: 'detail-value' },
                                          takeoffTime ?? '—'
                                            )
                                  ),
                                  React.createElement(
                                      'div',
                                      { className: 'details-item' },
                                      React.createElement('span', null, 'Aeroporti'),
                                      React.createElement(
                                          'div',
                                          { className: 'airport-select-group' },
                                          [
                                              React.createElement(
                                                  'label',
                                                  { key: 'departure', className: 'airport-select-row' },
                                                  React.createElement('span', null, 'Partenza'),
                                                  React.createElement(
                                                      'select',
                                                      {
                                                          value: selectedGroupAirports.departure?.id ?? '',
                                                          onChange: (event) =>
                                                              handleAirportSelectChange(
                                                                  selectedGroup,
                                                                  'departure',
                                                                  event.target.value
                                                              ),
                                                          disabled: airportsLoading,
                                                          className: 'airport-select',
                                                      },
                                                      airportOptions.map((option) =>
                                                          React.createElement(
                                                              'option',
                                                              {
                                                                  key: option.value,
                                                                  value: option.value,
                                                              },
                                                              option.label
                                                          )
                                                      )
                                                  )
                                              ),
                                              React.createElement(
                                                  'label',
                                                  { key: 'arrival', className: 'airport-select-row' },
                                                  React.createElement('span', null, 'Arrivo'),
                                                  React.createElement(
                                                      'select',
                                                      {
                                                          value: selectedGroupAirports.arrival?.id ?? '',
                                                          onChange: (event) =>
                                                              handleAirportSelectChange(
                                                                  selectedGroup,
                                                                  'arrival',
                                                                  event.target.value
                                                              ),
                                                          disabled:
                                                              airportsLoading || selectedGroupAirports.arrivalSameAsDeparture,
                                                          className: 'airport-select',
                                                      },
                                                      airportOptions.map((option) =>
                                                          React.createElement(
                                                              'option',
                                                              {
                                                                  key: option.value,
                                                                  value: option.value,
                                                              },
                                                              option.label
                                                          )
                                                      )
                                                  )
                                              ),
                                              React.createElement(
                                                  'label',
                                                  { key: 'alternate', className: 'airport-select-row' },
                                                  React.createElement('span', null, 'Alternato'),
                                                  React.createElement(
                                                      'select',
                                                      {
                                                          value: selectedGroupAirports.alternate?.id ?? '',
                                                          onChange: (event) =>
                                                              handleAirportSelectChange(
                                                                  selectedGroup,
                                                                  'alternate',
                                                                  event.target.value
                                                              ),
                                                          disabled: airportsLoading,
                                                          className: 'airport-select',
                                                      },
                                                      [{ value: '', label: 'Nessun alternato' }, ...airportOptions.slice(1)].map((option) =>
                                                          React.createElement(
                                                              'option',
                                                              {
                                                                  key: `alternate-${option.value}`,
                                                                  value: option.value,
                                                              },
                                                              option.label
                                                          )
                                                      )
                                                  )
                                              ),
                                              React.createElement(
                                                  'label',
                                                  { key: 'arrivalSame', className: 'airport-checkbox' },
                                                  React.createElement('input', {
                                                      type: 'checkbox',
                                                      checked: Boolean(selectedGroupAirports.arrivalSameAsDeparture),
                                                      onChange: (event) =>
                                                          handleArrivalSameToggle(selectedGroup, event.target.checked),
                                                  }),
                                                  React.createElement('span', null, 'Arrivo uguale alla partenza')
                                              ),
                                              airportsError &&
                                                  React.createElement(
                                                      'div',
                                                      { key: 'airports-error', className: 'airport-error' },
                                                      airportsError
                                                  ),
                                          ].filter(Boolean)
                                      )
                                  ),
                                  React.createElement(
                                      'div',
                                      { className: 'details-item' },
                                      React.createElement('span', null, 'Radioset'),
                                      selectedGroup.sharedRadios
                                          ? renderRadioChannels(selectedGroup.sharedRadios, {
                                                editable: canEditSelectedGroupMetadata,
                                                radioNotes: selectedGroupRadioNotes,
                                                onNoteChange: (radioKey, channelKey, value) =>
                                                    handleRadioNoteChange(selectedGroup.id, radioKey, channelKey, value),
                                            })
                                          : React.createElement(
                                                'div',
                                                { className: 'detail-value' },
                                                'Nessuna radio trovata'
                                            )
                                  )
                              ),
                              isNonEmptyString(selectedGroupPackageValue) &&
                                  React.createElement(
                                      'div',
                                      { className: 'package-companions' },
                                      React.createElement(
                                          'div',
                                          { className: 'package-companions-title' },
                                          'Altri voli nel package'
                                      ),
                                      groupsSharingPackage.length === 0
                                          ? React.createElement(
                                                'div',
                                                { className: 'package-companions-empty' },
                                                'Nessun altro volo con questo package.'
                                            )
                                          : React.createElement(
                                                'ul',
                                                { className: 'package-companions-list' },
                                                groupsSharingPackage.map((group) =>
                                                    React.createElement(
                                                        'li',
                                                        { key: group.id, className: 'package-companions-item' },
                                                        group.name ?? group.id
                                                    )
                                                )
                                            )
                                  ),
                              React.createElement('h3', { className: 'section-title' }, 'Waypoints'),
                              selectedGroup.steerpoints.length > 0
                                  ? renderSteerpoints(selectedGroup.steerpoints, missionStartSeconds)
                                  : React.createElement(
                                        'div',
                                        { className: 'empty-state' },
                                        'Nessun waypoint definito.'
                                    ),
                              React.createElement('h3', { className: 'section-title' }, 'Unità selezionata'),
                              !selectedUnit
                                  ? React.createElement(
                                        'div',
                                        { className: 'empty-state' },
                                        'Seleziona un\'unità per vedere i dettagli.'
                                    )
                                  : React.createElement(
                                        'div',
                                        { className: 'details-grid' },
                                        Object.entries(selectedUnit)
                                            .filter(([key]) => !['id', 'unitKey', 'steerpoints'].includes(key))
                                            .map(([key, value]) =>
                                                React.createElement(
                                                    'div',
                                                    { key: key, className: 'details-item' },
                                                    React.createElement('span', null, formatLabel(key)),
                                                    React.createElement(
                                                        'div',
                                                        { className: 'detail-value' },
                                                        formatValue(value)
                                                    )
                                                )
                                            )
                                  )
                          )
                )
            )
        );
    }

    const root = document.getElementById('mission-root');
    if (root) {
        ReactDOM.createRoot(root).render(React.createElement(MissionApp));
    }
})();
