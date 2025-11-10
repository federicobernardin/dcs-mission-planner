import os
import json
from zipfile import ZipFile
from io import BytesIO
from dcs.lua.parse import parse # Importa il parser Lua da pydcs

def extract_miz_to_json(miz_path: str, output_path: str) -> str:
    """
    Estrae il contenuto del file 'mission' dal .miz e lo converte in JSON.
    
    :param miz_path: Percorso del file .miz.
    :param output_path: Percorso del file JSON da salvare.
    :return: Percorso del file JSON salvato o solleva un'eccezione in caso di errore.
    """
    if not os.path.exists(miz_path):
        raise FileNotFoundError(f"Errore: File .miz non trovato a: {miz_path}")

    # 1. Apri l'archivio .miz (che è un file ZIP)
    try:
        with ZipFile(miz_path, 'r') as zf:
            # 2. Estrai il contenuto del file 'mission'
            try:
                # Il file 'mission' è l'oggetto Lua principale
                mission_content = zf.read('mission').decode('utf-8')
            except KeyError:
                raise FileNotFoundError("Errore: File 'mission' non trovato all'interno dell'archivio .miz.")
    except Exception as e:
        raise IOError(f"Errore nell'apertura o lettura del file .miz: {e}")

    # 3. Parsifica il codice Lua con pydcs
    # 'parse' converte il codice Lua in un dizionario Python (dict)
    print("Parsificazione del codice Lua...")
    mission_data = parse(mission_content)
    
    # 4. Filtra e organizza i dati (Opzionale ma utile)
    # L'intera 'mission_data' è molto grande. Filtriamo per gli elementi richiesti:
    
    try:
        # Estrazione del nome della missione, orari, ecc.
        nome_missione = mission_data.get('general', {}).get('name', 'Missione Senza Nome')
        teatro = mission_data.get('theatre', 'Sconosciuto')
        orario_iniziale_secondi = mission_data.get('start_time', 0)
        
        # Estrazione dei gruppi aerei (planes)
        coalizioni = mission_data.get('coalition', {})
        estratti_aerei = {}

        for side, side_data in coalizioni.items():
            estratti_aerei[side] = []
            if 'countries' in side_data:
                for country in side_data['countries']:
                    if 'plane' in country.get('groups', {}):
                        for group in country['groups']['plane']:
                            # Estrazione degli steerpoint, radio e aerei
                            unit_info = {
                                'nome_gruppo': group.get('name'),
                                'tipo_aereo': group['units'][0].get('type'),
                                'set_radio_freq': group['units'][0].get('frequency'),
                                'waypoints': [
                                    {
                                        'id': wp.get('id'),
                                        'lat': wp['action']['data']['lat'],
                                        'lon': wp['action']['data']['lon'],
                                        'alt': wp['action']['data']['alt'],
                                        'velocita': wp['action']['data'].get('speed', 'N/A')
                                    }
                                    for wp in group['route']['points']
                                ]
                            }
                            estratti_aerei[side].append(unit_info)

        final_json_data = {
            'nome_missione': nome_missione,
            'teatro': teatro,
            'orario_iniziale_secondi': orario_iniziale_secondi,
            'dati_aerei': estratti_aerei,
            # Se vuoi l'intero file, usa mission_data direttamente
        }
        
    except Exception as e:
        print(f"Attenzione: Errore durante il filtraggio dei dati. Esportando il dato grezzo. Errore: {e}")
        final_json_data = mission_data


    # 5. Salva il file JSON
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(final_json_data, f, ensure_ascii=False, indent=4)
    
    print(f"SUCCESSO: Dati estratti e salvati in: {output_path}")
    return output_path

# ===================================
# === ESEMPIO DI UTILIZZO ===
# ===================================

# Modifica questi percorsi
MIZ_FILE = '../mix.miz' 
JSON_OUTPUT = 'dati_missione_estratti.json'

try:
    extract_miz_to_json(MIZ_FILE, JSON_OUTPUT)
except Exception as e:
    print(f"Errore critico durante l'estrazione: {e}")