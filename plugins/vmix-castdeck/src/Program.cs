using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Xml.Linq;

namespace CastDeck.VMixBridge
{
    internal sealed class StudioItem
    {
        public string Id;
        public string Name;
        public override string ToString()
        {
            return Name + "  (" + Id + ")";
        }
    }

    internal static class Bridge
    {
        public static string NormalizeServer(string value)
        {
            value = (value ?? "").Trim();
            if (value.Length == 0) value = "http://127.0.0.1:3000";
            return value.TrimEnd('/');
        }

        public static string NormalizeApi(string value)
        {
            value = (value ?? "").Trim();
            if (value.Length == 0) value = "http://127.0.0.1:8088/api/";
            value = value.TrimEnd('/');
            if (!value.EndsWith("/api", StringComparison.OrdinalIgnoreCase))
                value += "/api";
            return value + "/";
        }

        public static string Get(string url, int timeoutMs)
        {
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = "GET";
            req.Timeout = timeoutMs;
            req.ReadWriteTimeout = timeoutMs;
            req.UserAgent = "CastDeck-VMix-Bridge/1.0";
            using (var resp = (HttpWebResponse)req.GetResponse())
            using (var reader = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                return reader.ReadToEnd();
        }

        public static List<StudioItem> DiscoverStudios(string castdeckServer)
        {
            var result = new List<StudioItem>();
            string body = Get(NormalizeServer(castdeckServer) + "/api/studios", 2500);
            var serializer = new JavaScriptSerializer();
            var rows = serializer.Deserialize<List<Dictionary<string, object>>>(body);
            if (rows == null) return result;
            foreach (var row in rows)
            {
                object rawId, rawName;
                if (!row.TryGetValue("id", out rawId) || rawId == null) continue;
                row.TryGetValue("name", out rawName);
                result.Add(new StudioItem
                {
                    Id = Convert.ToString(rawId),
                    Name = rawName == null || Convert.ToString(rawName).Length == 0 ? Convert.ToString(rawId) : Convert.ToString(rawName)
                });
            }
            return result;
        }

        public static string CastDeckUrl(string server, string studioId, string signal)
        {
            return NormalizeServer(server) + "/out/" + Uri.EscapeDataString(studioId) + "?src=" +
                   (signal == "vpgm" ? "vpgm" : "pgm");
        }

        public static string VMixStatus(string api)
        {
            string xml = Get(NormalizeApi(api), 2500);
            var doc = XDocument.Parse(xml);
            var version = doc.Root == null ? null : doc.Root.Element("version");
            return version == null ? "vMix conectado" : "vMix conectado — versão " + version.Value;
        }

        public static void AddBrowser(string api, string castdeckUrl)
        {
            string url = NormalizeApi(api) + "?Function=AddInput&Value=" +
                         Uri.EscapeDataString("Browser|" + castdeckUrl);
            Get(url, 5000);
        }
    }

    internal sealed class MainForm : Form
    {
        private readonly TextBox txtCastDeck = new TextBox();
        private readonly TextBox txtVMix = new TextBox();
        private readonly ComboBox cmbStudio = new ComboBox();
        private readonly ComboBox cmbSignal = new ComboBox();
        private readonly Label lblStatus = new Label();
        private readonly Button btnDiscover = new Button();
        private readonly Button btnAdd = new Button();
        private readonly Button btnCopy = new Button();
        private readonly Button btnPreview = new Button();

        public MainForm()
        {
            Text = "CastDeck vMix Bridge";
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(660, 470);
            MinimumSize = new Size(660, 470);
            MaximumSize = new Size(660, 470);
            MaximizeBox = false;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            BackColor = Color.FromArgb(11, 13, 20);
            ForeColor = Color.FromArgb(231, 233, 245);
            Font = new Font("Segoe UI", 9F);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            var title = new Label();
            title.Text = "CastDeck  ×  vMix";
            title.Font = new Font("Segoe UI Semibold", 20F);
            title.ForeColor = Color.FromArgb(236, 231, 255);
            title.SetBounds(24, 18, 500, 42);
            Controls.Add(title);

            var sub = new Label();
            sub.Text = "Adiciona o Programa do CastDeck como Web Browser input no vMix.";
            sub.ForeColor = Color.FromArgb(156, 160, 181);
            sub.SetBounds(26, 62, 600, 24);
            Controls.Add(sub);

            AddLabel("Servidor CastDeck", 24, 102);
            txtCastDeck.SetBounds(24, 124, 390, 28);
            txtCastDeck.Text = "http://127.0.0.1:3000";
            StyleInput(txtCastDeck);
            Controls.Add(txtCastDeck);

            btnDiscover.Text = "Atualizar estúdios";
            btnDiscover.SetBounds(430, 122, 190, 30);
            StyleButton(btnDiscover, false);
            btnDiscover.Click += (s, e) => RefreshStudios();
            Controls.Add(btnDiscover);

            AddLabel("Estúdio", 24, 166);
            cmbStudio.SetBounds(24, 188, 400, 28);
            cmbStudio.DropDownStyle = ComboBoxStyle.DropDown;
            StyleInput(cmbStudio);
            Controls.Add(cmbStudio);

            AddLabel("Sinal", 444, 166);
            cmbSignal.SetBounds(444, 188, 176, 28);
            cmbSignal.DropDownStyle = ComboBoxStyle.DropDownList;
            cmbSignal.Items.Add("PGM 16:9");
            cmbSignal.Items.Add("PGM vertical 9:16");
            cmbSignal.SelectedIndex = 0;
            StyleInput(cmbSignal);
            Controls.Add(cmbSignal);

            AddLabel("API do vMix", 24, 230);
            txtVMix.SetBounds(24, 252, 390, 28);
            txtVMix.Text = "http://127.0.0.1:8088/api/";
            StyleInput(txtVMix);
            Controls.Add(txtVMix);

            var hint = new Label();
            hint.Text = "Ative Settings → Web Controller no vMix.";
            hint.ForeColor = Color.FromArgb(139, 143, 165);
            hint.SetBounds(430, 254, 210, 24);
            Controls.Add(hint);

            btnAdd.Text = "Adicionar ao vMix";
            btnAdd.SetBounds(24, 306, 220, 42);
            StyleButton(btnAdd, true);
            btnAdd.Click += (s, e) => AddInput();
            Controls.Add(btnAdd);

            btnCopy.Text = "Copiar URL";
            btnCopy.SetBounds(258, 306, 120, 42);
            StyleButton(btnCopy, false);
            btnCopy.Click += (s, e) => CopyUrl();
            Controls.Add(btnCopy);

            btnPreview.Text = "Abrir prévia";
            btnPreview.SetBounds(392, 306, 120, 42);
            StyleButton(btnPreview, false);
            btnPreview.Click += (s, e) => Preview();
            Controls.Add(btnPreview);

            var statusBox = new Panel();
            statusBox.SetBounds(24, 368, 612, 76);
            statusBox.BackColor = Color.FromArgb(17, 20, 31);
            statusBox.BorderStyle = BorderStyle.FixedSingle;
            Controls.Add(statusBox);

            lblStatus.Text = "Pronto.";
            lblStatus.ForeColor = Color.FromArgb(168, 174, 197);
            lblStatus.SetBounds(12, 8, 584, 58);
            lblStatus.AutoEllipsis = true;
            statusBox.Controls.Add(lblStatus);

            Shown += (s, e) => RefreshAll();
            AcceptButton = btnAdd;
        }

        private void AddLabel(string text, int x, int y)
        {
            var label = new Label();
            label.Text = text;
            label.ForeColor = Color.FromArgb(176, 180, 201);
            label.SetBounds(x, y, 250, 20);
            Controls.Add(label);
        }

        private static void StyleInput(Control control)
        {
            control.BackColor = Color.FromArgb(21, 24, 37);
            control.ForeColor = Color.FromArgb(235, 237, 247);
            var box = control as TextBoxBase;
            if (box != null) box.BorderStyle = BorderStyle.FixedSingle;
        }

        private static void StyleButton(Button button, bool primary)
        {
            button.FlatStyle = FlatStyle.Flat;
            button.FlatAppearance.BorderSize = 0;
            button.BackColor = primary ? Color.FromArgb(124, 92, 255) : Color.FromArgb(29, 33, 49);
            button.ForeColor = Color.White;
            button.Font = new Font("Segoe UI Semibold", 9F);
            button.Cursor = Cursors.Hand;
        }

        private string SelectedStudioId()
        {
            var item = cmbStudio.SelectedItem as StudioItem;
            string text = (cmbStudio.Text ?? "").Trim();
            if (item != null && text == item.ToString()) return item.Id;
            int open = text.LastIndexOf('(');
            int close = text.LastIndexOf(')');
            if (open >= 0 && close > open) return text.Substring(open + 1, close - open - 1).Trim();
            return text;
        }

        private string SelectedSignal()
        {
            return cmbSignal.SelectedIndex == 1 ? "vpgm" : "pgm";
        }

        private void RefreshAll()
        {
            RefreshStudios();
            RefreshVMix();
        }

        private void RefreshStudios()
        {
            try
            {
                UseWaitCursor = true;
                var studios = Bridge.DiscoverStudios(txtCastDeck.Text);
                cmbStudio.Items.Clear();
                foreach (var studio in studios) cmbStudio.Items.Add(studio);
                if (cmbStudio.Items.Count > 0) cmbStudio.SelectedIndex = 0;
                SetStatus(studios.Count == 0
                    ? "Nenhum estúdio encontrado. Abra o CastDeck e clique em Atualizar estúdios."
                    : studios.Count + " estúdio(s) encontrado(s).");
            }
            catch (Exception ex)
            {
                SetStatus("CastDeck indisponível: " + ex.Message);
            }
            finally { UseWaitCursor = false; }
        }

        private void RefreshVMix()
        {
            try
            {
                SetStatus(Bridge.VMixStatus(txtVMix.Text));
            }
            catch (Exception)
            {
                SetStatus("vMix não respondeu. Abra o vMix e ative Settings → Web Controller (porta 8088).");
            }
        }

        private void AddInput()
        {
            string studio = SelectedStudioId();
            if (studio.Length == 0)
            {
                MessageBox.Show(this, "Escolha um estúdio ou cole o ID.", "CastDeck", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            try
            {
                UseWaitCursor = true;
                string castdeckUrl = Bridge.CastDeckUrl(txtCastDeck.Text, studio, SelectedSignal());
                Bridge.AddBrowser(txtVMix.Text, castdeckUrl);
                SetStatus("Web Browser input enviado ao vMix.\n" + castdeckUrl);
                MessageBox.Show(this, "Input adicionado ao vMix.\n\nO vMix pode levar alguns segundos para abrir o navegador.",
                    "CastDeck vMix Bridge", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            catch (Exception ex)
            {
                SetStatus("Falha ao adicionar no vMix: " + ex.Message);
                MessageBox.Show(this, "Não foi possível adicionar o input.\n\n" + ex.Message +
                    "\n\nConfirme Settings → Web Controller no vMix.",
                    "CastDeck vMix Bridge", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            finally { UseWaitCursor = false; }
        }

        private void CopyUrl()
        {
            string studio = SelectedStudioId();
            if (studio.Length == 0) { SetStatus("Escolha um estúdio primeiro."); return; }
            string url = Bridge.CastDeckUrl(txtCastDeck.Text, studio, SelectedSignal());
            try { Clipboard.SetText(url); SetStatus("URL copiada:\n" + url); }
            catch (Exception ex) { SetStatus("Não foi possível copiar: " + ex.Message); }
        }

        private void Preview()
        {
            string studio = SelectedStudioId();
            if (studio.Length == 0) { SetStatus("Escolha um estúdio primeiro."); return; }
            string url = Bridge.CastDeckUrl(txtCastDeck.Text, studio, SelectedSignal());
            try { Process.Start(url); SetStatus("Prévia aberta:\n" + url); }
            catch (Exception ex) { SetStatus("Não foi possível abrir a prévia: " + ex.Message); }
        }

        private void SetStatus(string text)
        {
            lblStatus.Text = text;
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            if (args.Length > 0 && args[0] == "--send")
            {
                HeadlessSend(args);
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }

        private static void HeadlessSend(string[] args)
        {
            string log = Path.Combine(Path.GetTempPath(), "castdeck-vmix-bridge.log");
            try
            {
                // --send <castdeck-server> <vmix-api> <studio-id> [pgm|vpgm]
                string castdeck = args.Length > 1 ? args[1] : "http://127.0.0.1:3000";
                string api = args.Length > 2 ? args[2] : "http://127.0.0.1:8088/api/";
                string studio = args.Length > 3 ? args[3] : "";
                string signal = args.Length > 4 ? args[4] : "pgm";
                if (studio.Length == 0) throw new ArgumentException("studio-id ausente");
                string url = Bridge.CastDeckUrl(castdeck, studio, signal);
                File.WriteAllText(log, "URL=" + url + Environment.NewLine);
                Bridge.AddBrowser(api, url);
                File.AppendAllText(log, "OK" + Environment.NewLine);
            }
            catch (Exception ex)
            {
                try { File.AppendAllText(log, "ERRO=" + ex.Message + Environment.NewLine); } catch { }
            }
        }
    }
}
