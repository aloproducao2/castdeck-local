/*
CastDeck PGM Source for OBS Studio
Copyright (C) 2026 Miguel Kallemback / flue.live

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 2 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.
*/

#include <obs-module.h>
#include <obs-frontend-api.h>
#include <plugin-support.h>

#include <QCheckBox>
#include <QComboBox>
#include <QDialog>
#include <QDialogButtonBox>
#include <QEventLoop>
#include <QFormLayout>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QLabel>
#include <QLineEdit>
#include <QMessageBox>
#include <QNetworkAccessManager>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QPushButton>
#include <QSpinBox>
#include <QTimer>
#include <QUrl>
#include <QVector>
#include <QWidget>

#include <algorithm>
#include <cstring>

OBS_DECLARE_MODULE()
OBS_MODULE_USE_DEFAULT_LOCALE(PLUGIN_NAME, "en-US")

static QWidget *main_window()
{
	return static_cast<QWidget *>(obs_frontend_get_main_window());
}

static QString normalized_server(QString server)
{
	server = server.trimmed();
	if (server.isEmpty())
		server = QStringLiteral("http://127.0.0.1:3000");
	while (server.endsWith(QLatin1Char('/')))
		server.chop(1);
	return server;
}

struct Studio {
	QString id;
	QString name;
};

static QVector<Studio> discover_studios(const QString &server, QString *error)
{
	QVector<Studio> studios;
	QNetworkAccessManager manager;
	QNetworkRequest request(QUrl(normalized_server(server) + QStringLiteral("/api/studios")));
	request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::NoLessSafeRedirectPolicy);
	QNetworkReply *reply = manager.get(request);
	QEventLoop loop;
	QObject::connect(reply, &QNetworkReply::finished, &loop, &QEventLoop::quit);
	QTimer::singleShot(2500, &loop, &QEventLoop::quit);
	loop.exec();

	const QByteArray body = reply->readAll();
	const auto netError = reply->error();
	reply->deleteLater();
	if (netError != QNetworkReply::NoError) {
		if (error)
			*error = reply->errorString();
		return studios;
	}
	const QJsonDocument doc = QJsonDocument::fromJson(body);
	QJsonArray arr;
	if (doc.isArray())
		arr = doc.array();
	else if (doc.isObject() && doc.object().value(QStringLiteral("studios")).isArray())
		arr = doc.object().value(QStringLiteral("studios")).toArray();
	for (const QJsonValue &v : arr) {
		const QJsonObject o = v.toObject();
		const QString id = o.value(QStringLiteral("id")).toString();
		if (id.isEmpty())
			continue;
		studios.push_back({id, o.value(QStringLiteral("name")).toString(id)});
	}
	return studios;
}

static QString source_name(const QString &studio, const QString &signal)
{
	const QString kind = signal == QStringLiteral("vpgm") ? QStringLiteral("Vertical") : QStringLiteral("PGM");
	return QStringLiteral("CastDeck ") + kind + QStringLiteral(" — ") + studio;
}

static void fit_scene_item(obs_sceneitem_t *item, int width, int height)
{
	obs_video_info ovi;
	if (!obs_get_video_info(&ovi) || !ovi.base_width || !ovi.base_height)
		return;
	const float scale = std::min(float(ovi.base_width) / float(width), float(ovi.base_height) / float(height));
	vec2 pos = {float(ovi.base_width - width * scale) * 0.5f,
		    float(ovi.base_height - height * scale) * 0.5f};
	vec2 sc = {scale, scale};
	obs_sceneitem_set_pos(item, &pos);
	obs_sceneitem_set_scale(item, &sc);
}

static bool create_or_update(const QString &server, const QString &studio, const QString &signal, int width, int height,
			     int fps, bool audio, QString *error)
{
	const QString url = normalized_server(server) + QStringLiteral("/out/") + studio +
			    QStringLiteral("?src=") + signal;
	const QString name = source_name(studio, signal);
	const QByteArray nameUtf8 = name.toUtf8();
	const QByteArray urlUtf8 = url.toUtf8();

	obs_data_t *settings = obs_data_create();
	obs_data_set_string(settings, "url", urlUtf8.constData());
	obs_data_set_int(settings, "width", width);
	obs_data_set_int(settings, "height", height);
	obs_data_set_bool(settings, "fps_custom", true);
	obs_data_set_int(settings, "fps", fps);
	obs_data_set_bool(settings, "shutdown", false);
	obs_data_set_bool(settings, "restart_when_active", true);
	obs_data_set_bool(settings, "reroute_audio", audio);
	obs_data_set_string(settings, "css",
			    "html,body{background:transparent!important;margin:0;overflow:hidden}"
			    "video{width:100%;height:100%;object-fit:contain}");

	obs_source_t *source = obs_get_source_by_name(nameUtf8.constData());
	if (source && std::strcmp(obs_source_get_id(source), "browser_source") != 0) {
		if (error)
			*error = QStringLiteral("Já existe uma fonte chamada \"%1\" que não é uma Browser Source.").arg(name);
		obs_source_release(source);
		obs_data_release(settings);
		return false;
	}
	if (!source)
		source = obs_source_create("browser_source", nameUtf8.constData(), settings, nullptr);
	else
		obs_source_update(source, settings);
	obs_data_release(settings);
	if (!source) {
		if (error)
			*error = QStringLiteral("Não foi possível criar a Browser Source no OBS.");
		return false;
	}

	obs_source_t *scene_source = obs_frontend_get_current_scene();
	if (!scene_source) {
		if (error)
			*error = QStringLiteral("Nenhum scene ativo no OBS.");
		obs_source_release(source);
		return false;
	}
	obs_scene_t *scene = obs_scene_from_source(scene_source);
	obs_sceneitem_t *item = scene ? obs_scene_find_source(scene, nameUtf8.constData()) : nullptr;
	if (!item && scene)
		item = obs_scene_add(scene, source);
	if (item)
		fit_scene_item(item, width, height);
	obs_source_set_audio_active(source, audio);
	obs_source_release(scene_source);
	obs_source_release(source);
	return true;
}

static void remove_from_scene(const QString &studio, const QString &signal)
{
	const QString name = source_name(studio, signal);
	const QByteArray nameUtf8 = name.toUtf8();
	obs_source_t *source = obs_get_source_by_name(nameUtf8.constData());
	if (!source)
		return;
	obs_source_t *scene_source = obs_frontend_get_current_scene();
	if (scene_source) {
		obs_scene_t *scene = obs_scene_from_source(scene_source);
		obs_sceneitem_t *item = scene ? obs_scene_find_source(scene, nameUtf8.constData()) : nullptr;
		if (item)
			obs_sceneitem_remove(item);
		obs_source_release(scene_source);
	}
	obs_source_release(source);
}

static void open_dialog(void *)
{
	QWidget *parent = main_window();
	QDialog dialog(parent);
	dialog.setWindowTitle(QStringLiteral("CastDeck PGM Source"));
	dialog.setMinimumWidth(520);
	auto *layout = new QFormLayout(&dialog);

	auto *server = new QLineEdit(QStringLiteral("http://127.0.0.1:3000"), &dialog);
	auto *studio = new QComboBox(&dialog);
	studio->setEditable(true);
	studio->setMinimumContentsLength(36);
	auto *studioHint = new QLabel(QStringLiteral("Abra o CastDeck para descobrir os estúdios."), &dialog);
	studioHint->setWordWrap(true);
	auto *refresh = new QPushButton(QStringLiteral("Atualizar estúdios"), &dialog);
	auto *signal = new QComboBox(&dialog);
	signal->addItem(QStringLiteral("Programa horizontal (16:9)"), QStringLiteral("pgm"));
	signal->addItem(QStringLiteral("Programa vertical (9:16)"), QStringLiteral("vpgm"));
	auto *width = new QSpinBox(&dialog);
	width->setRange(320, 3840);
	width->setValue(1920);
	auto *height = new QSpinBox(&dialog);
	height->setRange(180, 2160);
	height->setValue(1080);
	auto *fps = new QSpinBox(&dialog);
	fps->setRange(1, 120);
	fps->setValue(60);
	auto *audio = new QCheckBox(QStringLiteral("Incluir áudio do programa"), &dialog);
	audio->setChecked(true);
	auto *buttons = new QDialogButtonBox(QDialogButtonBox::Ok | QDialogButtonBox::Cancel, &dialog);

	layout->addRow(QStringLiteral("Servidor CastDeck"), server);
	layout->addRow(QStringLiteral("Estúdio"), studio);
	layout->addRow(QString(), refresh);
	layout->addRow(QString(), studioHint);
	layout->addRow(QStringLiteral("Sinal"), signal);
	layout->addRow(QStringLiteral("Largura"), width);
	layout->addRow(QStringLiteral("Altura"), height);
	layout->addRow(QStringLiteral("FPS"), fps);
	layout->addRow(QString(), audio);
	layout->addRow(buttons);

	const auto refreshStudios = [&]() {
		QString error;
		const auto list = discover_studios(server->text(), &error);
		studio->clear();
		for (const Studio &s : list)
			studio->addItem(s.name + QStringLiteral("  (") + s.id + QStringLiteral(")"), s.id);
		if (list.isEmpty()) {
			studio->setEditText(QString());
			studioHint->setText(error.isEmpty()
						    ? QStringLiteral("Nenhum estúdio encontrado. Abra o CastDeck ou cole o ID abaixo.")
						    : QStringLiteral("Não foi possível consultar o CastDeck: %1").arg(error));
		} else {
			studioHint->setText(QStringLiteral("%1 estúdio(s) encontrado(s).").arg(list.size()));
			studio->setCurrentIndex(0);
		}
	};
	QObject::connect(refresh, &QPushButton::clicked, &dialog, refreshStudios);
	QObject::connect(buttons, &QDialogButtonBox::rejected, &dialog, &QDialog::reject);
	QObject::connect(buttons, &QDialogButtonBox::accepted, &dialog, [&]() {
		QString id = studio->currentData().toString().trimmed();
		if (id.isEmpty())
			id = studio->currentText().trimmed();
		if (id.isEmpty()) {
			QMessageBox::warning(&dialog, QStringLiteral("CastDeck"), QStringLiteral("Escolha um estúdio ou cole o ID."));
			return;
		}
		QString error;
		if (!create_or_update(server->text(), id, signal->currentData().toString(), width->value(), height->value(),
				      fps->value(), audio->isChecked(), &error)) {
			QMessageBox::critical(&dialog, QStringLiteral("CastDeck"), error);
			return;
		}
		QMessageBox::information(&dialog, QStringLiteral("CastDeck PGM"),
					 QStringLiteral("Fonte \"%1\" criada/atualizada no scene atual.")
						 .arg(source_name(id, signal->currentData().toString())));
		dialog.accept();
	});

	refreshStudios();
	dialog.exec();
}

extern "C" {
bool obs_module_load(void)
{
	obs_frontend_add_tools_menu_item("CastDeck PGM Source...", [](void *) { open_dialog(nullptr); }, nullptr);
	obs_log(LOG_INFO, "CastDeck PGM Source loaded (version %s)", PLUGIN_VERSION);
	return true;
}

void obs_module_unload(void)
{
	obs_log(LOG_INFO, "CastDeck PGM Source unloaded");
}
}
