"""Desktop receiver for the development BMR1 reader (not stock ECU diagnostics)."""
import json
import queue
import threading
import time
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox, ttk
from rom_capture import load_capture, verify_pair, CaptureError
from serial_capture import receive
from raw_capture import observe


class App:
    def __init__(self, root):
        self.root = root
        root.title('BMW M43 — ROM Reader PC 0.5')
        root.geometry('900x680')
        self.events = queue.Queue()
        self.cancel = threading.Event()
        self.busy = False
        self.closing = False
        self.stopping = False
        self.started_at = None
        self.finished_elapsed = None
        self.received_count = 0
        self.session_raw = False
        panel = ttk.Frame(root, padding=18)
        panel.pack(fill='both', expand=True)
        ttk.Label(panel, text='Lettore ROM interna — sviluppo', font=('', 17, 'bold')).pack(anchor='w')
        ttk.Label(panel, text='BMR1 richiede il firmware lettore. Osservazione grezza registra anche altri byte seriali.',
                  wraplength=690).pack(anchor='w', pady=(6, 16))
        row = ttk.Frame(panel)
        row.pack(fill='x')
        self.port = tk.StringVar()
        self.baud = tk.StringVar()
        ttk.Label(row, text='Porta').pack(side='left')
        self.ports = ttk.Combobox(row, textvariable=self.port, width=20)
        self.ports.pack(side='left', padx=8)
        ttk.Button(row, text='Aggiorna', command=self.refresh).pack(side='left')
        ttk.Label(row, text='Baud di acquisizione').pack(side='left', padx=(20, 8))
        ttk.Entry(row, textvariable=self.baud, width=12).pack(side='left')
        options = ttk.Frame(panel)
        options.pack(fill='x', pady=(10, 0))
        self.interface = tk.StringVar(value='tiny-ads')
        self.parity = tk.StringVar(value='N')
        ttk.Label(options, text='Interfaccia').pack(side='left')
        ttk.Combobox(options, textvariable=self.interface, values=('tiny-ads','generic'),
                     state='readonly', width=14).pack(side='left', padx=8)
        ttk.Label(options, text='Parità (da verificare)').pack(side='left', padx=(15, 8))
        ttk.Combobox(options, textvariable=self.parity, values=('N','E','O'),
                     state='readonly', width=5).pack(side='left')
        automatic = ttk.Frame(panel)
        automatic.pack(fill='x', pady=12)
        self.auto_stop = tk.BooleanVar(value=False)
        self.idle_seconds = tk.StringVar(value='5')
        ttk.Checkbutton(automatic, text='Osservazione grezza: STOP dopo silenzio di',
                        variable=self.auto_stop).pack(side='left')
        ttk.Entry(automatic, textvariable=self.idle_seconds, width=6).pack(side='left', padx=8)
        ttk.Label(automatic, text='secondi, dopo il primo byte').pack(side='left')
        actions = ttk.Frame(panel)
        actions.pack(fill='x')
        self.capture_button = ttk.Button(actions, text='Acquisisci .capture…', command=self.acquire)
        self.capture_button.pack(side='left')
        self.stop_button = ttk.Button(actions, text='STOP', command=self.stop, state='disabled')
        self.stop_button.pack(side='left', padx=10)
        ttk.Button(actions, text='Confronta 2 acquisizioni → BIN…', command=self.compare).pack(side='left')
        self.raw_button=ttk.Button(panel,text='AVVIA ascolto grezzo…',command=lambda:self.acquire(raw=True))
        self.raw_button.pack(anchor='w',pady=(10,0))
        self.status = tk.StringVar(value='Pronto')
        self.statistics = tk.StringVar(value='')
        ttk.Label(panel, textvariable=self.status, font=('', 11, 'bold')).pack(anchor='w', pady=(12, 3))
        ttk.Label(panel, textvariable=self.statistics).pack(anchor='w')
        self.progress = ttk.Progressbar(panel, maximum=256)
        self.progress.pack(fill='x', pady=14)
        self.log = tk.Text(panel, height=12, wrap='word', state='disabled')
        self.log.pack(fill='both', expand=True)
        self.write('Ascolto grezzo fino a STOP. BMR1 termina al completamento dei 256 blocchi.')
        self.root.after(100, self.poll)
        root.protocol('WM_DELETE_WINDOW', self.close)

    def write(self, text):
        self.log.configure(state='normal')
        self.log.insert('end', text + '\n')
        self.log.see('end')
        self.log.configure(state='disabled')

    def refresh(self):
        try:
            from serial.tools.list_ports import comports
            self.ports['values'] = [p.device for p in comports()]
            self.write('Elenco porte aggiornato; seleziona la porta verificata.')
        except ImportError:
            messagebox.showerror('Dipendenza mancante', 'Installa requirements.txt con pip.')

    def acquire(self,raw=False):
        if self.busy:
            return
        try:
            baud = int(self.baud.get())
            if baud <= 0 or not self.port.get().strip():
                raise ValueError()
        except ValueError:
            messagebox.showerror('Configurazione', 'Inserisci la porta e il baud di acquisizione.')
            return
        idle_timeout = None
        if raw and self.auto_stop.get():
            try:
                idle_timeout = float(self.idle_seconds.get().replace(',', '.'))
                if not 0 < idle_timeout < float('inf'):
                    raise ValueError()
            except ValueError:
                messagebox.showerror('Configurazione', 'Inserisci un intervallo di silenzio positivo in secondi.')
                return
        destination = filedialog.asksaveasfilename(defaultextension='.serial.json' if raw else '.capture',
                     filetypes=[('Osservazione seriale','*.serial.json')] if raw else [('BMR1', '*.capture')])
        if not destination:
            return
        self.cancel.clear()
        self.busy = True
        self.stopping = False
        self.session_raw = raw
        self.received_count = 0
        self.started_at = None
        self.finished_elapsed = None
        self.capture_button.configure(state='disabled')
        self.raw_button.configure(state='disabled')
        self.stop_button.configure(state='normal')
        self.progress['value'] = 0
        self.status.set('Apertura della porta…')
        self.statistics.set('')
        port = self.port.get().strip()
        interface, parity = self.interface.get(), self.parity.get()
        self.write('Preparazione ascolto grezzo fino a STOP.' if raw else 'Preparazione ricezione BMR1 fino al completamento o STOP.')
        if idle_timeout is not None:
            self.write('STOP automatico dopo {} secondi di silenzio successivi ai dati.'.format(idle_timeout))
        def opened():
            self.events.put(('opened', time.monotonic()))
        def worker():
            try:
                if raw:
                    captured=observe(port,destination,baud,parity,duration=None,
                                     cancel=self.cancel, idle_timeout=idle_timeout,
                                     progress=lambda n: self.events.put(('raw_progress', n)),
                                     on_open=opened)
                    result={'file':destination,**{k:captured[k] for k in ('byte_count','stop_reason','error','candidate_status_frames')}}
                else:
                    result = receive(port, destination, baud, cancel=self.cancel,
                                     timeout=None, on_open=opened,
                                     progress=lambda n: self.events.put(('progress', n)),
                                     interface=interface, parity=parity)
                self.events.put(('done', result))
            except Exception as exc:
                self.events.put(('error', str(exc)))
        threading.Thread(target=worker, daemon=True).start()

    def stop(self):
        if self.busy and not self.stopping:
            self.stopping = True
            self.cancel.set()
            self.stop_button.configure(state='disabled')
            self.status.set('Arresto e salvataggio…' if self.session_raw else 'Arresto…')

    def poll(self):
        try:
            while True:
                kind, value = self.events.get_nowait()
                if kind == 'opened':
                    self.started_at = value
                    self.write('Porta aperta. IN ASCOLTO: puoi ora accendere il quadro.')
                elif kind == 'raw_progress':
                    self.received_count = value
                elif kind == 'progress':
                    self.progress['value'] = value
                    self.received_count = value
                else:
                    self.busy = False
                    if self.started_at is not None:
                        self.finished_elapsed = max(0, time.monotonic() - self.started_at)
                    self.capture_button.configure(state='normal')
                    self.raw_button.configure(state='normal')
                    self.stop_button.configure(state='disabled')
                    self.status.set('Sessione salvata' if kind == 'done' else 'Errore')
                    if kind == 'done' and value.get('error'):
                        self.status.set('Errore seriale — dati ricevuti salvati')
                    self.write(('Risultato: ' if kind == 'done' else 'Errore: ') + str(value))
        except queue.Empty:
            pass
        if self.started_at is not None:
            elapsed = int(self.finished_elapsed if self.finished_elapsed is not None
                          else max(0, time.monotonic() - self.started_at))
            minutes, seconds = divmod(elapsed, 60)
            unit = 'byte' if self.session_raw else 'blocchi / 256'
            self.statistics.set('Tempo {:02d}:{:02d} — {} {}'.format(minutes, seconds, self.received_count, unit))
            if self.busy and not self.stopping:
                self.status.set('IN ASCOLTO')
        if self.closing and not self.busy:
            self.root.destroy()
            return
        self.root.after(100, self.poll)

    def compare(self):
        if self.busy:
            messagebox.showinfo('Acquisizione in corso', 'Completa o interrompi la ricezione.')
            return
        paths = filedialog.askopenfilenames(title='Seleziona due acquisizioni indipendenti',
                                           filetypes=[('BMR1', '*.capture')])
        if len(paths) != 2:
            return
        try:
            a, b = map(Path, paths)
            if a.resolve() == b.resolve() or a.samefile(b):
                raise CaptureError('Servono due file da acquisizioni indipendenti.')
            rom, report = verify_pair(load_capture(a), load_capture(b))
            destination = filedialog.asksaveasfilename(defaultextension='.bin', filetypes=[('ROM', '*.bin')])
            if not destination:
                return
            with Path(destination).open('xb') as handle:
                handle.write(rom)
            self.write('ROM salvata: ' + destination + '\n' + json.dumps(report, indent=2))
        except (OSError, ValueError) as exc:
            messagebox.showerror('Verifica fallita', str(exc))

    def close(self):
        if self.busy:
            self.closing = True
            self.stop()
        else:
            self.root.destroy()


if __name__ == '__main__':
    root = tk.Tk()
    App(root)
    root.mainloop()
