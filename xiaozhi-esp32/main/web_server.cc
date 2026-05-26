#include "web_server.h"
#include "application.h"

#include <esp_http_server.h>
#include <esp_log.h>
#include <cJSON.h>

#define TAG "WebServer"

static httpd_handle_t server = NULL;

static esp_err_t chat_handler(httpd_req_t* req) {
    char buf[512];
    int ret = httpd_req_recv(req, buf, sizeof(buf) - 1);

    if (ret <= 0) {
        httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Empty body");
        return ESP_FAIL;
    }

    buf[ret] = '\0';

    cJSON* root = cJSON_Parse(buf);
    if (!root) {
        httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid JSON");
        return ESP_FAIL;
    }

    cJSON* text = cJSON_GetObjectItem(root, "text");
    if (!cJSON_IsString(text)) {
        cJSON_Delete(root);
        httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Missing text");
        return ESP_FAIL;
    }

    Application::GetInstance().SendTextToAI(text->valuestring);

    cJSON_Delete(root);

    httpd_resp_set_type(req, "application/json");
    httpd_resp_sendstr(req, "{\"status\":\"ok\"}");
    return ESP_OK;
}

static esp_err_t index_handler(httpd_req_t* req) {
    const char* html = R"rawliteral(
<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>Otto Robot Chat</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body {
    font-family: Arial, sans-serif;
    max-width: 500px;
    margin: 40px auto;
    padding: 20px;
}
input {
    width: 100%;
    padding: 12px;
    font-size: 16px;
    box-sizing: border-box;
}
button {
    width: 100%;
    padding: 12px;
    font-size: 16px;
    margin-top: 10px;
}
#status {
    margin-top: 15px;
}
</style>
</head>
<body>
<h2>Otto Robot Chat</h2>
<input id="msg" placeholder="Nhập câu hỏi cho robot..." />
<button onclick="send()">Gửi</button>
<div id="status"></div>

<script>
async function send() {
    const text = document.getElementById('msg').value.trim();
    if (!text) return;

    document.getElementById('status').innerText = 'Đang gửi...';

    try {
        const res = await fetch('/chat', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({text})
        });

        if (!res.ok) throw new Error('Gửi thất bại');

        document.getElementById('status').innerText = 'Đã gửi: ' + text;
        document.getElementById('msg').value = '';
    } catch (e) {
        document.getElementById('status').innerText = 'Lỗi: ' + e.message;
    }
}

document.getElementById('msg').addEventListener('keydown', function(e) {
    if (e.key === 'Enter') send();
});
</script>
</body>
</html>
)rawliteral";

    httpd_resp_set_type(req, "text/html");
    httpd_resp_sendstr(req, html);
    return ESP_OK;
}

void WebServer::Start() {
   httpd_config_t config = HTTPD_DEFAULT_CONFIG();
config.server_port = 8088;
config.ctrl_port = 32768;
config.max_open_sockets = 2;
config.stack_size = 4096;
config.lru_purge_enable = true;
    if (httpd_start(&server, &config) != ESP_OK) {
        ESP_LOGE(TAG, "Failed to start web server");
        return;
    }

    httpd_uri_t index_uri = {
        .uri = "/",
        .method = HTTP_GET,
        .handler = index_handler,
        .user_ctx = NULL
    };
    httpd_register_uri_handler(server, &index_uri);

    httpd_uri_t chat_uri = {
        .uri = "/chat",
        .method = HTTP_POST,
        .handler = chat_handler,
        .user_ctx = NULL
    };
    httpd_register_uri_handler(server, &chat_uri);

    ESP_LOGI(TAG, "Web server started on port 80");
}

void WebServer::Stop() {
    if (server) {
        httpd_stop(server);
        server = NULL;
    }
}