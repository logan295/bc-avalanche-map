import unittest
from unittest.mock import patch
import place_photos as photos


class PlacePhotoTests(unittest.TestCase):
    place = {'name': 'Mt. Bachelor', 'coord': [-121.688, 43.979], 'region': 'oregon', 'kind': 'resort'}

    def setUp(self):
        photos._CACHE.clear()
        self.page = {'title': 'Mount Bachelor', 'pageimage': 'Bachelor.jpg',
                     'coordinates': [{'lat': 43.979, 'lon': -121.688, 'globe': 'earth'}]}
        self.info = {'thumburl': 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Bachelor.jpg',
                     'descriptionurl': 'https://commons.wikimedia.org/wiki/File:Bachelor.jpg', 'mime': 'image/jpeg',
                     'extmetadata': {'Artist': {'value': '<a href="https://example.com">The Photographer</a>'},
                                     'LicenseShortName': {'value': 'CC BY-SA 3.0'},
                                     'LicenseUrl': {'value': 'https://creativecommons.org/licenses/by-sa/3.0/'}}}

    def test_matching_requires_name_and_nearby_coordinates(self):
        self.assertEqual(photos.match_pages(self.place, {'1': self.page}), [self.page])
        for change in [{'title': 'Mount Hood'}, {'coordinates': [{'lat': 44.5, 'lon': -121.7}]},
                       {'coordinates': []}, {'coordinates': [{'lat': 43.979, 'lon': -121.688, 'globe': 'moon'}]}]:
            self.assertEqual(photos.match_pages(self.place, {'1': dict(self.page, **change)}), [])

    def test_only_licensed_images_with_attribution_and_trusted_media_urls(self):
        photo = photos.licensed_photo(self.page, self.info)
        self.assertEqual(photo['authors'][0]['displayName'], 'The Photographer')
        self.assertEqual(photo['license'], 'CC BY-SA 3.0')
        self.assertIn('commons.wikimedia.org/wiki/File:', photo['source_url'])
        for change in [{'thumburl': 'https://untrusted.example/photo.jpg'}, {'mime': 'image/svg+xml'},
                       {'extmetadata': {}}, {'descriptionurl': 'javascript:alert(1)'}]:
            self.assertIsNone(photos.licensed_photo(self.page, dict(self.info, **change)))

    def test_full_lookup_and_cache_preserve_license_without_api_key(self):
        replies = [{'1': self.page}, {'2': {'title': 'File:Bachelor.jpg', 'imageinfo': [self.info]}}]
        with patch.object(photos, 'request', side_effect=replies) as call:
            first = photos.photos(self.place)
            second = photos.photos(self.place)
        self.assertEqual(call.call_count, 2)
        self.assertEqual(first, second)
        self.assertEqual(len(first['photos']), 1)
        self.assertEqual(first['provider'], 'Wikimedia Commons')

    def test_missing_match_and_network_error_are_honest_empty_results(self):
        with patch.object(photos, 'request', return_value={}):
            self.assertEqual(photos.photos(self.place)['photos'], [])
        photos._CACHE.clear()
        with patch.object(photos, 'request', side_effect=TimeoutError):
            self.assertEqual(photos.photos(self.place)['photos'], [])


if __name__ == '__main__':
    unittest.main()
