package com.androsensor.camera

import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.location.Location
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.exifinterface.media.ExifInterface
import com.androsensor.data.PhotoQualityLevel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

data class GeoPhotoRecord(
    val photoGuid: String = UUID.randomUUID().toString(),
    val recordGuid: String = "",
    val sequenceNo: Int = 1,
    val uri: Uri,
    val displayName: String,
    val fileSizeBytes: Long = 0L,
    val timestampMillis: Long,
    val latitude: Double?,
    val longitude: Double?,
    val altitudeMeters: Double?,
    val accuracyMeters: Float?,
    val provider: String?,
    val locationSource: String = "LIVE_GPS",
    val locationFixAgeSeconds: Int? = 0
)

object GeoPhotoManager {

    /**
     * Saves a geo-tagged JPEG locally on device with GUID+number naming (e.g. "<recordGuid>_1.jpg").
     * Injects standard EXIF GPS coordinates and stores in Pictures/InfoTrack via MediaStore.
     */
    suspend fun saveGeoTaggedPhoto(
        context: Context,
        tempJpegFile: File,
        location: Location?,
        recordGuid: String = UUID.randomUUID().toString(),
        sequenceNo: Int = 1,
        locationSource: String = if (location != null) "LIVE_GPS" else "NONE",
        locationFixAgeSeconds: Int? = if (location != null) 0 else null,
        photoQualityLevel: PhotoQualityLevel = PhotoQualityLevel.BALANCED
    ): Result<GeoPhotoRecord> = withContext(Dispatchers.IO) {
        runCatching {
            val timestamp = System.currentTimeMillis()
            val photoGuid = UUID.randomUUID().toString()
            val fileName = "${recordGuid}_${sequenceNo}.jpg"

            // Optimize photo resolution & JPEG compression according to DB-configured quality level
            // while preserving EXIF orientation and keeping visual detail crisp.
            optimizeJpegInPlace(tempJpegFile, photoQualityLevel)

            if (location != null) {
                val exif = ExifInterface(tempJpegFile.absolutePath)
                exif.setGpsInfo(location)
                exif.setAttribute(
                    ExifInterface.TAG_IMAGE_DESCRIPTION,
                    "SIZ (Sahanın İzi) | guid=$photoGuid | qual=${photoQualityLevel.name} | src=$locationSource | age=${locationFixAgeSeconds ?: 0}s | acc=${if (location.hasAccuracy()) "${location.accuracy}m" else "n/a"} | provider=${location.provider}"
                )
                exif.saveAttributes()
            }

            val fileSize = tempJpegFile.length()
            val resolver = context.contentResolver
            val contentValues = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
                put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
                put(MediaStore.Images.Media.DATE_TAKEN, timestamp)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    put(
                        MediaStore.Images.Media.RELATIVE_PATH,
                        "${Environment.DIRECTORY_PICTURES}/SIZ"
                    )
                    put(MediaStore.Images.Media.IS_PENDING, 1)
                }
            }

            val collection = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            } else {
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI
            }

            val uri = resolver.insert(collection, contentValues)
                ?: error("Failed to create MediaStore entry")

            resolver.openOutputStream(uri)?.use { out ->
                tempJpegFile.inputStream().use { input ->
                    input.copyTo(out)
                }
            } ?: error("Failed to open output stream for $uri")

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val publishValues = ContentValues().apply {
                    put(MediaStore.Images.Media.IS_PENDING, 0)
                }
                resolver.update(uri, publishValues, null, null)
            }

            tempJpegFile.delete()

            GeoPhotoRecord(
                photoGuid = photoGuid,
                recordGuid = recordGuid,
                sequenceNo = sequenceNo,
                uri = uri,
                displayName = fileName,
                fileSizeBytes = fileSize,
                timestampMillis = timestamp,
                latitude = location?.latitude,
                longitude = location?.longitude,
                altitudeMeters = if (location?.hasAltitude() == true) location.altitude else null,
                accuracyMeters = if (location?.hasAccuracy() == true) location.accuracy else null,
                provider = location?.provider?.uppercase(),
                locationSource = locationSource,
                locationFixAgeSeconds = locationFixAgeSeconds
            )
        }
    }

    private fun optimizeJpegInPlace(file: File, qualityLevel: PhotoQualityLevel) {
        // MAXIMUM preserves the camera sensor's native full-resolution JPEG with zero re-compression loss.
        if (qualityLevel == PhotoQualityLevel.MAXIMUM) return

        val orientation = runCatching {
            ExifInterface(file.absolutePath).getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            )
        }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)

        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return

        val maxDim = qualityLevel.maxDimensionPx
        var sampleSize = 1
        while (bounds.outWidth / sampleSize > maxDim * 2 || bounds.outHeight / sampleSize > maxDim * 2) {
            sampleSize *= 2
        }

        val decoded = BitmapFactory.decodeFile(
            file.absolutePath,
            BitmapFactory.Options().apply { inSampleSize = sampleSize }
        ) ?: return

        val rotated = when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> rotateBitmap(decoded, 90f)
            ExifInterface.ORIENTATION_ROTATE_180 -> rotateBitmap(decoded, 180f)
            ExifInterface.ORIENTATION_ROTATE_270 -> rotateBitmap(decoded, 270f)
            else -> decoded
        }
        if (rotated !== decoded) decoded.recycle()

        val longest = maxOf(rotated.width, rotated.height)
        val finalBitmap = if (longest > maxDim) {
            val ratio = maxDim.toFloat() / longest.toFloat()
            val targetW = (rotated.width * ratio).toInt().coerceAtLeast(1)
            val targetH = (rotated.height * ratio).toInt().coerceAtLeast(1)
            Bitmap.createScaledBitmap(rotated, targetW, targetH, true).also {
                if (it !== rotated) rotated.recycle()
            }
        } else {
            rotated
        }

        FileOutputStream(file, false).use { fos ->
            finalBitmap.compress(Bitmap.CompressFormat.JPEG, qualityLevel.jpegQuality, fos)
        }
        finalBitmap.recycle()
    }

    private fun rotateBitmap(source: Bitmap, degrees: Float): Bitmap {
        val matrix = Matrix().apply { postRotate(degrees) }
        return Bitmap.createBitmap(source, 0, 0, source.width, source.height, matrix, true)
    }

    suspend fun deleteLocalPhoto(context: Context, uriString: String): Boolean =
        withContext(Dispatchers.IO) {
            runCatching {
                val uri = Uri.parse(uriString)
                context.contentResolver.delete(uri, null, null) > 0
            }.getOrDefault(false)
        }

    suspend fun loadThumbnail(context: Context, uri: Uri, maxDim: Int = 256): Bitmap? =
        withContext(Dispatchers.IO) {
            runCatching {
                val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                context.contentResolver.openInputStream(uri)?.use {
                    BitmapFactory.decodeStream(it, null, options)
                }
                var sampleSize = 1
                while (options.outWidth / sampleSize > maxDim * 2 || options.outHeight / sampleSize > maxDim * 2) {
                    sampleSize *= 2
                }
                val decodeOptions = BitmapFactory.Options().apply { inSampleSize = sampleSize }
                context.contentResolver.openInputStream(uri)?.use {
                    BitmapFactory.decodeStream(it, null, decodeOptions)
                }
            }.getOrNull()
        }
}
