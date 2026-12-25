package com.mahmouddraj.pantry;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.AtomicFile;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;

/** A daily notification saying what's planned for dinner. */
public class Reminder extends BroadcastReceiver {
    private static final String SHOW = "com.mahmouddraj.pantry.DINNER";

    static void schedule(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent intent = PendingIntent.getBroadcast(context, 0,
                new Intent(context, Reminder.class).setAction(SHOW),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        alarms.cancel(intent);
        String hour = context.getSharedPreferences("sync", Context.MODE_PRIVATE).getString("remind", "");
        if (hour.isEmpty()) return;
        ZonedDateTime next = ZonedDateTime.now().withHour(Integer.parseInt(hour)).withMinute(0).withSecond(0).withNano(0);
        if (!next.isAfter(ZonedDateTime.now())) next = next.plusDays(1);
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.toInstant().toEpochMilli(), intent);
    }

    // Also runs after a restart or an update, which clear alarms.
    @Override
    public void onReceive(Context context, Intent intent) {
        if (SHOW.equals(intent.getAction())) show(context);
        schedule(context);
    }

    private void show(Context context) {
        try {
            byte[] data = new AtomicFile(new File(context.getFilesDir(), "recipes.json")).readFully();
            JSONArray records = new JSONArray(new String(data, StandardCharsets.UTF_8));
            String today = LocalDate.now().toString();
            List<String> dinners = new ArrayList<>();
            for (int i = 0; i < records.length(); i++) {
                JSONObject record = records.getJSONObject(i);
                if ("meal".equals(record.optString("kind")) && !record.has("of") && !record.optBoolean("deleted")
                        && !record.optBoolean("lunch")
                        && today.equals(record.optString("date"))) {
                    dinners.add(record.optString("title"));
                }
            }
            if (dinners.isEmpty()) return;
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel("dinner", "Dinner reminder",
                    NotificationManager.IMPORTANCE_DEFAULT));
            PendingIntent open = PendingIntent.getActivity(context, 1, new Intent(context, MainActivity.class),
                    PendingIntent.FLAG_IMMUTABLE);
            manager.notify(1, new Notification.Builder(context, "dinner")
                    .setSmallIcon(android.R.drawable.ic_popup_reminder)
                    .setContentTitle("Tonight's dinner")
                    .setContentText(String.join(", ", dinners))
                    .setContentIntent(open)
                    .setAutoCancel(true)
                    .build());
        } catch (Exception e) {
            android.util.Log.w("Pantry", "Reminder failed", e);
        }
    }
}
