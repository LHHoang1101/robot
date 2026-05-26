#include <esp_log.h>
#include <esp_err.h>
#include <nvs.h>
#include <nvs_flash.h>
#include <driver/gpio.h>
#include <esp_event.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <esp_system.h>
#include "esp_wifi.h" 

#include "application.h"

#define TAG "main"
#define RESET_WIFI_BUTTON GPIO_NUM_47 

void button_reset_wifi_task(void *pvParameter) {
    gpio_config_t io_conf = {};
    io_conf.intr_type = GPIO_INTR_DISABLE;
    io_conf.mode = GPIO_MODE_INPUT;
    io_conf.pin_bit_mask = (1ULL << RESET_WIFI_BUTTON);
    io_conf.pull_down_en = GPIO_PULLDOWN_DISABLE;
    io_conf.pull_up_en = GPIO_PULLUP_ENABLE;
    gpio_config(&io_conf);

    int hold_time = 0;
    bool is_pressed = false;
    bool long_press_triggered = false; 

    while(1) {
        if (gpio_get_level(RESET_WIFI_BUTTON) == 0) { 
            hold_time++;
            is_pressed = true;

            if (hold_time >= 30 && !long_press_triggered) { 
                long_press_triggered = true; 
                ESP_LOGE(TAG, "LONG PRESS: DANG XOA WI-FI!...");
                esp_wifi_restore(); 
                esp_restart(); 
            }
        } 
        else {
            if (is_pressed) {
                hold_time = 0;
                is_pressed = false;
                long_press_triggered = false;
            }
        }
        vTaskDelay(pdMS_TO_TICKS(100)); 
    }
}

extern "C" void app_main(void)
{
    ESP_ERROR_CHECK(esp_event_loop_create_default());

    esp_err_t ret = nvs_flash_init();
    if (ret == ESP_ERR_NVS_NO_FREE_PAGES || ret == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_LOGW(TAG, "Erasing NVS flash to fix corruption");
        ESP_ERROR_CHECK(nvs_flash_erase());
        ret = nvs_flash_init();
    }
    ESP_ERROR_CHECK(ret);

    xTaskCreate(button_reset_wifi_task, "reset_btn_task", 2048, NULL, 2, NULL);

    auto& app = Application::GetInstance();
    app.Start();
}